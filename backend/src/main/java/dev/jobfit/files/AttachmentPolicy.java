package dev.jobfit.files;

import dev.jobfit.shared.api.ApiError;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.zip.ZipInputStream;
import org.springframework.web.multipart.MultipartFile;

final class AttachmentPolicy {
    static void document(MultipartFile file,String ext) throws IOException {
        try (var stream=file.getInputStream()) {
            if (ext.equals("pdf") && new String(stream.readNBytes(5),StandardCharsets.US_ASCII).equals("%PDF-")) return;
            if (ext.equals("doc")) {
                try (var fs=new org.apache.poi.poifs.filesystem.POIFSFileSystem(stream)) {
                    if (fs.getRoot().hasEntry("WordDocument")) return;
                } catch (RuntimeException | IOException malformed) { throw ApiError.invalid("DOC 文件无效"); }
            }
            if (ext.equals("docx")) {
                try (var zip=new ZipInputStream(stream)) {
                    long remaining=100_000_000;
                    for (var entry=zip.getNextEntry();entry!=null;entry=zip.getNextEntry()) {
                        if (entry.getName().equals("word/document.xml")) return;
                        remaining-=zip.skip(remaining);
                        if (remaining<=0) break;
                    }
                } catch (IOException malformed) { throw ApiError.invalid("DOCX 文件无效"); }
            }
        }
        throw ApiError.invalid("文件内容与扩展名不符");
    }

    static String interview(MultipartFile file,String ext) throws IOException {
        if (Set.of("txt","md").contains(ext)) {
            text(file.getBytes());
            return "text/plain";
        }
        String mime=switch(ext) {
            case "mp3" -> "audio/mpeg";
            case "wav" -> "audio/wav";
            case "m4a" -> "audio/mp4";
            case "mp4" -> "video/mp4";
            case "mov" -> "video/quicktime";
            case "webm" -> "video/webm";
            default -> throw ApiError.invalid("不支持的面试附件");
        };
        Path tmp=Files.createTempFile("jobfit-", "."+ext);
        try {
            file.transferTo(tmp);
            var probe=new ProcessBuilder("ffprobe","-v","error","-protocol_whitelist","file",
                "-format_whitelist",switch(ext) {
                    case "wav","mp3" -> ext;
                    case "webm" -> "matroska,webm";
                    default -> "mov";
                },"-show_entries","stream=codec_type",
                "-of","csv=p=0",tmp.toString()).redirectError(ProcessBuilder.Redirect.DISCARD).start();
            if (!probe.waitFor(15,TimeUnit.SECONDS)) {
                probe.destroyForcibly();
                throw ApiError.invalid("媒体检查超时");
            }
            var tracks=probe.inputReader().lines().toList();
            if (probe.exitValue()!=0 || !tracks.contains("audio") || tracks.contains("video")!=mime.startsWith("video"))
                throw ApiError.invalid("请检查音视频格式，视频须包含音轨");
            return mime;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw ApiError.invalid("媒体检查中断");
        } catch (IOException e) {
            throw new ApiError.Failure(503,"MEDIA_UNAVAILABLE","请检查后端 ffprobe 安装",Map.of());
        } finally { Files.deleteIfExists(tmp); }
    }

    static String text(byte[] bytes) {
        try {
            var value=StandardCharsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(bytes)).toString();
            if (!value.isBlank() && value.indexOf(0)<0 && value.codePointCount(0,value.length())<=100000) return value;
        } catch (IOException ignored) {}
        throw ApiError.invalid("请上传非空 UTF-8 文本，最多 10 万字");
    }
}
