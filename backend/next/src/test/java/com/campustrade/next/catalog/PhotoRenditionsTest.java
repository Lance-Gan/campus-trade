package com.campustrade.next.catalog;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.zip.CRC32;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class PhotoRenditionsTest {
    static {
        System.setProperty("java.awt.headless", "true");
    }

    @Test
    void correctsJpegOrientationAndDiscardsOriginalMetadata() throws Exception {
        byte[] source = image(37, 21, "jpeg");
        byte[] marker = "EXIF synthetic private location".getBytes(StandardCharsets.US_ASCII);
        ByteBuffer tiff = ByteBuffer.allocate(26).order(ByteOrder.LITTLE_ENDIAN);
        tiff.putShort((short) 0x4949).putShort((short) 42).putInt(8).putShort((short) 1);
        tiff.putShort((short) 0x112).putShort((short) 3).putInt(1).putShort((short) 6).putShort((short) 0).putInt(0);
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        try (DataOutputStream jpeg = new DataOutputStream(output)) {
            jpeg.write(source, 0, 2);
            jpeg.writeShort(0xffe1);
            jpeg.writeShort(2 + 6 + tiff.array().length + marker.length);
            jpeg.write("Exif\0\0".getBytes(StandardCharsets.US_ASCII));
            jpeg.write(tiff.array());
            jpeg.write(marker);
            jpeg.write(source, 2, source.length - 2);
        }
        PhotoRenditions.Result photo = PhotoRenditions.render(output.toByteArray());
        assertThat(photo.width()).isEqualTo(21);
        assertThat(photo.height()).isEqualTo(37);
        for (byte[] rendition : new byte[][]{photo.display(), photo.thumbnail()}) {
            assertThat(new String(rendition, StandardCharsets.ISO_8859_1)).doesNotContain("Exif", "synthetic private location");
            assertThat(ImageIO.read(new ByteArrayInputStream(rendition)).getHeight()).isEqualTo(37);
        }
    }

    @Test
    void usesPreferredSizeForDisplayAndThumbnail() throws Exception {
        PhotoRenditions.Result photo = PhotoRenditions.render(image(1800, 900, "png"));
        assertThat(photo.width()).isEqualTo(1600);
        assertThat(photo.height()).isEqualTo(800);
        BufferedImage thumbnail = ImageIO.read(new ByteArrayInputStream(photo.thumbnail()));
        assertThat(thumbnail.getWidth()).isEqualTo(480);
        assertThat(thumbnail.getHeight()).isEqualTo(240);
    }

    @Test
    void decodesWebpIntoCleanJpeg() throws Exception {
        byte[] webp = Base64.getDecoder().decode("UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==");
        PhotoRenditions.Result result = PhotoRenditions.render(webp);
        assertThat(result.width()).isOne();
        assertThat(ImageIO.read(new ByteArrayInputStream(result.display())).getHeight()).isOne();
    }

    @Test
    void rejectsCompressedDimensionsBeforeReadingPixelsAndRejectsUnsupportedContent() throws Exception {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] header = ByteBuffer.allocate(17).putInt(0x49484452).putInt(6000).putInt(5000)
                .put((byte) 8).put((byte) 2).put((byte) 0).put((byte) 0).put((byte) 0).array();
        CRC32 checksum = new CRC32();
        checksum.update(header);
        try (DataOutputStream png = new DataOutputStream(output)) {
            png.writeLong(0x89504E470D0A1A0AL);
            png.writeInt(13);
            png.write(header);
            png.writeInt((int) checksum.getValue());
        }
        assertThatThrownBy(() -> PhotoRenditions.render(output.toByteArray())).isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("20-megapixel");
        assertThatThrownBy(() -> PhotoRenditions.render("GIF89a".getBytes(StandardCharsets.US_ASCII)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("JPEG, PNG or WebP");
        assertThatThrownBy(() -> PhotoRenditions.render(new byte[PhotoRenditions.MAXIMUM_SOURCE_BYTES + 1]))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("8 MiB");
    }

    private static byte[] image(int width, int height, String format) throws Exception {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        assertThat(ImageIO.write(new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB), format, bytes)).isTrue();
        return bytes.toByteArray();
    }
}
