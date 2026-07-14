package com.campus.trade.service;

import com.campus.trade.dto.FileUploadResponse;
import io.minio.BucketExistsArgs;
import io.minio.MakeBucketArgs;
import io.minio.MinioClient;
import io.minio.PutObjectArgs;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.util.Set;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class FileUploadService {

    private static final long MAX_IMAGE_SIZE = 5 * 1024 * 1024;

    private static final Set<String> ALLOWED_IMAGE_TYPES = Set.of(
            "image/jpeg",
            "image/png",
            "image/webp",
            "image/gif"
    );

    private final MinioClient minioClient;

    @Value("${app.minio.bucket-name}")
    private String bucketName;

    @Value("${app.minio.public-url}")
    private String publicUrl;

    public FileUploadResponse uploadImage(MultipartFile file, String folder) {
        validateImage(file);

        try {
            ensureBucketExists();

            String objectName = buildObjectName(file, folder);
            String contentType = file.getContentType();

            minioClient.putObject(
                    PutObjectArgs.builder()
                            .bucket(bucketName)
                            .object(objectName)
                            .stream(file.getInputStream(), file.getSize(), -1)
                            .contentType(contentType)
                            .build()
            );

            String url = publicUrl + "/" + bucketName + "/" + objectName;

            return new FileUploadResponse(
                    url,
                    objectName,
                    contentType,
                    file.getSize()
            );
        } catch (Exception e) {
            throw new IllegalStateException("File upload failed.");
        }
    }

    private void validateImage(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new IllegalArgumentException("File is required.");
        }

        String contentType = file.getContentType();

        if (contentType == null || !ALLOWED_IMAGE_TYPES.contains(contentType)) {
            throw new IllegalArgumentException("Only JPG, PNG, WEBP, or GIF images are allowed.");
        }

        if (file.getSize() > MAX_IMAGE_SIZE) {
            throw new IllegalArgumentException("Image size must not exceed 5MB.");
        }
    }

    private void ensureBucketExists() throws Exception {
        boolean exists = minioClient.bucketExists(
                BucketExistsArgs.builder()
                        .bucket(bucketName)
                        .build()
        );

        if (!exists) {
            minioClient.makeBucket(
                    MakeBucketArgs.builder()
                            .bucket(bucketName)
                            .build()
            );
        }
    }

    private String buildObjectName(MultipartFile file, String folder) {
        String safeFolder = sanitizeFolder(folder);
        String extension = getExtension(file.getOriginalFilename());

        return safeFolder + "/" + UUID.randomUUID() + extension;
    }

    private String sanitizeFolder(String folder) {
        if (folder == null || folder.isBlank()) {
            return "common";
        }

        String safeFolder = folder.replaceAll("[^a-zA-Z0-9/_-]", "");

        if (safeFolder.isBlank()) {
            return "common";
        }

        return safeFolder;
    }

    private String getExtension(String filename) {
        if (filename == null || !filename.contains(".")) {
            return ".jpg";
        }

        String extension = filename.substring(filename.lastIndexOf(".")).toLowerCase();

        if (extension.length() > 10) {
            return ".jpg";
        }

        return extension;
    }
}
