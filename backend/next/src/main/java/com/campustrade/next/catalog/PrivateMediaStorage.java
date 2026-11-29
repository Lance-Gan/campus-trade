package com.campustrade.next.catalog;

import io.minio.BucketExistsArgs;
import io.minio.GetBucketPolicyArgs;
import io.minio.GetObjectArgs;
import io.minio.MinioClient;
import io.minio.PutObjectArgs;
import io.minio.RemoveObjectArgs;
import io.minio.errors.ErrorResponseException;
import jakarta.annotation.PostConstruct;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
public class PrivateMediaStorage {
    private final String endpoint;
    private final String bucket;
    private final MinioClient client;

    PrivateMediaStorage(@Value("${CTNEXT_S3_ENDPOINT}") String endpoint, @Value("${CTNEXT_BUCKET}") String bucket,
                        @Value("${CTNEXT_S3_ACCESS_KEY}") String access, @Value("${CTNEXT_S3_SECRET_KEY}") String secret) {
        this.endpoint = endpoint;
        this.bucket = bucket;
        client = MinioClient.builder().endpoint(endpoint).region("us-east-1").credentials(access, secret).build();
        client.setTimeout(3_000, 12_000, 12_000);
    }

    @PostConstruct
    void checkPrivateBucket() throws InterruptedException {
        boolean available = false;
        for (int attempt = 0; attempt < 20 && !available; attempt++) {
            try {
                available = client.bucketExists(BucketExistsArgs.builder().bucket(bucket).build());
            } catch (Exception ignored) {
                // The isolated object service may still be starting.
            }
            if (!available) Thread.sleep(500);
        }
        if (!available) throw new IllegalStateException("The dedicated media bucket is unavailable");
        try {
            String policy = client.getBucketPolicy(GetBucketPolicyArgs.builder().bucket(bucket).build());
            if (policy != null && !policy.isBlank()) throw new IllegalStateException("The media bucket must have no bucket policy");
        } catch (ErrorResponseException ex) {
            if (!"NoSuchBucketPolicy".equals(ex.errorResponse().code())) throw new IllegalStateException("Could not verify the media bucket policy");
        } catch (Exception ex) {
            if (ex instanceof IllegalStateException state) throw state;
            throw new IllegalStateException("Could not verify the media bucket policy");
        }
        String key = "health/" + UUID.randomUUID();
        byte[] marker = { 42 };
        put(key, marker, "application/octet-stream");
        try (HttpClient anonymous = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4)).build()) {
            int status = anonymous.send(HttpRequest.newBuilder(URI.create(endpoint + "/" + bucket + "/" + key))
                    .timeout(Duration.ofSeconds(5)).GET().build(), HttpResponse.BodyHandlers.discarding()).statusCode();
            if (status != 401 && status != 403) throw new IllegalStateException("The media bucket must deny unsigned object reads");
            if (get(key, 1)[0] != marker[0]) throw new IllegalStateException("Media bucket probe returned unexpected bytes");
        } catch (IOException ex) {
            throw new IllegalStateException("Could not verify unsigned media requests");
        } finally {
            remove(key);
        }
    }

    public void requireAvailableBucket() {
        try {
            if (client.bucketExists(BucketExistsArgs.builder().bucket(bucket).build())) return;
        } catch (Exception ex) {
            throw unavailable();
        }
        throw unavailable();
    }

    void put(String key, byte[] bytes, String contentType) {
        try {
            client.putObject(PutObjectArgs.builder().bucket(bucket).object(key).contentType(contentType)
                    .stream(new ByteArrayInputStream(bytes), bytes.length, -1).build());
        } catch (Exception ex) {
            throw unavailable();
        }
    }

    byte[] get(String key, int length) {
        try (var stream = client.getObject(GetObjectArgs.builder().bucket(bucket).object(key).build())) {
            byte[] photo = stream.readNBytes(length + 1);
            if (photo.length != length) throw unavailable();
            return photo;
        } catch (Exception ex) {
            throw unavailable();
        }
    }

    void remove(String key) {
        try {
            client.removeObject(RemoveObjectArgs.builder().bucket(bucket).object(key).build());
        } catch (Exception ex) {
            throw unavailable();
        }
    }

    private static ResponseStatusException unavailable() {
        return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Photo storage is temporarily unavailable.");
    }
}
