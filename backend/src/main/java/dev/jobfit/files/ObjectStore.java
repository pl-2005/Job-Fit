package dev.jobfit.files;

import dev.jobfit.shared.api.ApiError;
import io.minio.*;
import io.minio.errors.ErrorResponseException;
import io.minio.errors.MinioException;
import java.io.*;
import java.net.URI;
import java.time.Duration;
import java.util.*;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

/** 封装 MinIO 对象读写并将存储异常转换为业务 API 错误。 */
@Component
class ObjectStore {
    private static final int CONNECT_ATTEMPTS = 3;
    private static final Duration CONNECT_RETRY_DELAY = Duration.ofSeconds(1);
    private final String bucket;
    private final MinioClient client;

    ObjectStore(Environment env) {
        bucket = env.getProperty("MINIO_BUCKET", "jobfit");
        String url = env.getProperty("MINIO_ENDPOINT", "");
        String access = env.getProperty("MINIO_ACCESS_KEY", "");
        String secret = env.getProperty("MINIO_SECRET_KEY", "");
        if (url.isBlank() && access.isBlank() && secret.isBlank()) {
            client = null;
            return;
        }
        if (url.isBlank() || access.isBlank() || secret.isBlank())
            throw new IllegalStateException("私有 MinIO 配置不完整，请检查 MINIO_ENDPOINT、MINIO_ACCESS_KEY、MINIO_SECRET_KEY");
        var uri = URI.create(url);
        if (!"https".equals(uri.getScheme()) && !Set.of("127.0.0.1", "localhost").contains(uri.getHost()))
            throw new IllegalStateException("私有 MinIO 需要 HTTPS");
        client = MinioClient.builder().endpoint(url).credentials(access, secret).build();
        new StartupProbe("私有 MinIO 服务", CONNECT_ATTEMPTS, CONNECT_RETRY_DELAY).verify(
            () -> client.bucketExists(BucketExistsArgs.builder().bucket(bucket).build()),
            "无法连接私有 MinIO 服务，请检查服务、地址和凭据");
    }

    private ApiError.Failure unavailable() {
        return new ApiError.Failure(503, "STORAGE_UNAVAILABLE", client == null ?
            "尚未配置私有 MinIO，请检查后端对象存储设置" : "无法读写私有 MinIO，请检查服务、存储桶和权限", Map.of());
    }

    private void ensureBucketExists() throws MinioException {
        if (client.bucketExists(BucketExistsArgs.builder().bucket(bucket).build())) return;

        try {
            client.makeBucket(MakeBucketArgs.builder().bucket(bucket).build());
        } catch (ErrorResponseException e) {
            // Another upload may have created the bucket after the existence check.
            if (!"BucketAlreadyOwnedByYou".equals(e.errorResponse().code())) throw e;
        }
    }

    void put(Asset asset, InputStream input) {
        if (client == null) throw unavailable();
        try {
            ensureBucketExists();
            client.putObject(PutObjectArgs.builder().bucket(bucket).object(asset.storageKey)
                .stream(input, asset.byteSize, -1L).contentType(asset.mimeType).build());
            if (client.statObject(StatObjectArgs.builder().bucket(bucket).object(asset.storageKey).build()).size()
                    != asset.byteSize) throw unavailable();
        } catch (Exception e) { throw unavailable(); }
    }

    InputStream get(String key) {
        if (client == null) throw unavailable();
        try {
            return client.getObject(GetObjectArgs.builder().bucket(bucket).object(key).build());
        } catch (Exception e) { throw unavailable(); }
    }

    InputStream range(String key,long start,long size) {
        if (client == null) throw unavailable();
        try {
            return client.getObject(GetObjectArgs.builder().bucket(bucket).object(key).offset(start).length(size).build());
        } catch (Exception e) { throw unavailable(); }
    }

    void copy(String source,String target) {
        if (client == null) throw unavailable();
        try {
            client.copyObject(CopyObjectArgs.builder().bucket(bucket).object(target)
                .source(SourceObject.builder().bucket(bucket).object(source).build()).build());
        } catch (Exception e) { throw unavailable(); }
    }

    void remove(String key) {
        if (client == null) throw unavailable();
        try {
            client.removeObject(RemoveObjectArgs.builder().bucket(bucket).object(key).build());
        } catch (Exception e) { throw unavailable(); }
    }
}
