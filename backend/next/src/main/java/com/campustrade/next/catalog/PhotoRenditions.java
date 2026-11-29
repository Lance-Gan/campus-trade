package com.campustrade.next.catalog;

import static com.campustrade.next.catalog.CatalogHttp.invalid;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.geom.AffineTransform;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Iterator;
import java.util.Locale;
import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReadParam;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.MemoryCacheImageInputStream;
import javax.imageio.stream.MemoryCacheImageOutputStream;

final class PhotoRenditions {
    static final int MAXIMUM_SOURCE_BYTES = 8 * 1024 * 1024;
    static final int MAXIMUM_RENDITION_BYTES = 4 * 1024 * 1024;
    private static final int MAXIMUM_PIXELS = 20_000_000;
    private static final int DISPLAY_SIZE = 1600;
    private static final int THUMBNAIL_SIZE = 480;

    private PhotoRenditions() {}

    record Result(byte[] display, byte[] thumbnail, int width, int height) {}

    static Result render(byte[] bytes) {
        if (bytes.length == 0 || bytes.length > MAXIMUM_SOURCE_BYTES) throw invalid("Choose a photo up to 8 MiB.");
        String format = format(bytes);
        try (var stream = new MemoryCacheImageInputStream(new ByteArrayInputStream(bytes))) {
            Iterator<ImageReader> readers = ImageIO.getImageReaders(stream);
            if (!readers.hasNext()) throw invalid("The image could not be decoded.");
            ImageReader reader = readers.next();
            try {
                if (!reader.getFormatName().toLowerCase(Locale.ROOT).equals(format)) throw invalid("The image signature does not match its contents.");
                reader.setInput(stream, true, true);
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                if (width < 1 || height < 1 || (long) width * height > MAXIMUM_PIXELS || Math.max(width, height) > 20_000) {
                    throw invalid("Choose an image within the 20-megapixel photo limit.");
                }
                ImageReadParam params = reader.getDefaultReadParam();
                int factor = Math.max(1, Math.max(width, height) / DISPLAY_SIZE);
                params.setSourceSubsampling(factor, factor, 0, 0);
                BufferedImage source = reader.read(0, params);
                int orientation = format.equals("jpeg") ? jpegOrientation(bytes) : 1;
                BufferedImage oriented = orient(source, orientation);
                BufferedImage display = scaled(oriented, DISPLAY_SIZE);
                BufferedImage thumbnail = scaled(oriented, THUMBNAIL_SIZE);
                return new Result(jpeg(display), jpeg(thumbnail), display.getWidth(), display.getHeight());
            } finally {
                reader.dispose();
            }
        } catch (IOException | IllegalArgumentException | IndexOutOfBoundsException ex) {
            throw invalid("The image could not be decoded.");
        }
    }

    private static String format(byte[] bytes) {
        if (bytes.length >= 3 && bytes[0] == (byte) 0xff && bytes[1] == (byte) 0xd8 && bytes[2] == (byte) 0xff) return "jpeg";
        if (bytes.length >= 8 && bytes[0] == (byte) 0x89 && chars(bytes, 1, "PNG\r\n\u001a\n")) return "png";
        if (bytes.length >= 12 && chars(bytes, 0, "RIFF") && chars(bytes, 8, "WEBP")) return "webp";
        throw invalid("Choose a JPEG, PNG or WebP photo.");
    }

    private static boolean chars(byte[] bytes, int offset, String sequence) {
        for (int i = 0; i < sequence.length(); i++) if (bytes[offset + i] != sequence.charAt(i)) return false;
        return true;
    }

    private static BufferedImage orient(BufferedImage source, int orientation) {
        int width = source.getWidth();
        int height = source.getHeight();
        AffineTransform transform = switch (orientation) {
            case 2 -> new AffineTransform(-1, 0, 0, 1, width, 0);
            case 3 -> new AffineTransform(-1, 0, 0, -1, width, height);
            case 4 -> new AffineTransform(1, 0, 0, -1, 0, height);
            case 5 -> new AffineTransform(0, 1, 1, 0, 0, 0);
            case 6 -> new AffineTransform(0, 1, -1, 0, height, 0);
            case 7 -> new AffineTransform(0, -1, -1, 0, height, width);
            case 8 -> new AffineTransform(0, -1, 1, 0, 0, width);
            default -> new AffineTransform();
        };
        BufferedImage target = new BufferedImage(orientation < 5 ? width : height,
                orientation < 5 ? height : width, BufferedImage.TYPE_INT_RGB);
        Graphics2D graphics = target.createGraphics();
        try {
            graphics.setColor(Color.WHITE);
            graphics.fillRect(0, 0, target.getWidth(), target.getHeight());
            graphics.drawImage(source, transform, null);
        } finally {
            graphics.dispose();
        }
        return target;
    }

    private static BufferedImage scaled(BufferedImage source, int maximum) {
        double ratio = Math.min(1, (double) maximum / Math.max(source.getWidth(), source.getHeight()));
        if (ratio == 1) return source;
        int width = Math.max(1, (int) Math.round(source.getWidth() * ratio));
        int height = Math.max(1, (int) Math.round(source.getHeight() * ratio));
        BufferedImage target = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        Graphics2D graphics = target.createGraphics();
        try {
            graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
            graphics.drawImage(source, 0, 0, width, height, null);
        } finally {
            graphics.dispose();
        }
        return target;
    }

    private static byte[] jpeg(BufferedImage image) throws IOException {
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (var stream = new MemoryCacheImageOutputStream(bytes)) {
            writer.setOutput(stream);
            ImageWriteParam params = writer.getDefaultWriteParam();
            params.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            params.setCompressionQuality(0.86f);
            writer.write(null, new IIOImage(image, null, null), params);
        } finally {
            writer.dispose();
        }
        if (bytes.size() > MAXIMUM_RENDITION_BYTES) throw invalid("The image could not be reduced to a safe rendition.");
        return bytes.toByteArray();
    }

    private static int jpegOrientation(byte[] bytes) {
        int position = 2;
        while (position + 4 <= bytes.length && bytes[position] == (byte) 0xff) {
            int marker = Byte.toUnsignedInt(bytes[position + 1]);
            if (marker == 0xff) {
                position++;
                continue;
            }
            if (marker == 0xda || marker == 0xd9) break;
            int length = (Byte.toUnsignedInt(bytes[position + 2]) << 8) + Byte.toUnsignedInt(bytes[position + 3]);
            if (length < 2 || position + length + 2 > bytes.length) break;
            if (marker == 0xe1 && length >= 16 && chars(bytes, position + 4, "Exif\u0000\u0000")) {
                return tiffOrientation(ByteBuffer.wrap(bytes, position + 10, length - 8).slice());
            }
            position += length + 2;
        }
        return 1;
    }

    private static int tiffOrientation(ByteBuffer tiff) {
        int order = tiff.getShort(0);
        if (order == 0x4949) tiff.order(ByteOrder.LITTLE_ENDIAN);
        else if (order != 0x4d4d) return 1;
        if (tiff.getShort(2) != 42) return 1;
        int offset = tiff.getInt(4);
        if (offset < 8 || offset > tiff.limit() - 2) return 1;
        int count = Short.toUnsignedInt(tiff.getShort(offset));
        for (int i = 0; i < count; i++) {
            int tag = offset + 2 + i * 12;
            if (tag > tiff.limit() - 12) return 1;
            if (tiff.getShort(tag) == 0x0112 && tiff.getShort(tag + 2) == 3 && tiff.getInt(tag + 4) == 1) {
                int value = tiff.getShort(tag + 8);
                return value >= 1 && value <= 8 ? value : 1;
            }
        }
        return 1;
    }
}
