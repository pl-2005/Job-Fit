package dev.jobfit.files;

import dev.jobfit.shared.api.ApiError;
import java.io.*;
import java.util.*;
import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;
import org.springframework.web.multipart.MultipartFile;

/** 按用途限制文件类型，另外校验照片的可解码性、实际格式和分辨率。 */
final class UploadPolicy {
    static final Set<String> DOCUMENTS = Set.of("doc","docx","ppt","pptx","xls","xlsx","md","txt","pdf");

    static String inspect(MultipartFile file, String purpose, String name) throws IOException {
        if (file.isEmpty() || name.isBlank() || name.length() > 255 || name.matches("(?s).*[\\\\/\\p{Cntrl}].*"))
            throw ApiError.invalid("文件为空或名称无效");
        String ext = name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        boolean external="application_external".equals(purpose) && Set.of("doc","docx","pdf").contains(ext);
        if (external) AttachmentPolicy.document(file,ext);
        if (external || "import".equals(purpose) && DOCUMENTS.contains(ext)) {
            return switch (ext) {
                case "pdf" -> "application/pdf";
                case "txt", "md" -> "text/plain";
                case "doc" -> "application/msword";
                case "xls" -> "application/vnd.ms-excel";
                case "ppt" -> "application/vnd.ms-powerpoint";
                case "docx" -> "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
                case "pptx" -> "application/vnd.openxmlformats-officedocument.presentationml.presentation";
                default -> "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
            };
        }
        if (("photo".equals(purpose) || "interview".equals(purpose)) && Set.of("jpg","jpeg","png","webp").contains(ext)) {
            try (var stream = file.getInputStream(); var input = new MemoryCacheImageInputStream(stream)) {
                var readers = ImageIO.getImageReaders(input);
                if (!readers.hasNext()) throw ApiError.invalid("无法读取照片");
                var reader = readers.next();
                try {
                    reader.setInput(input);
                    String type = reader.getFormatName().toLowerCase(Locale.ROOT);
                    if (!type.equals(ext.equals("jpg") ? "jpeg" : ext)
                        || (long) reader.getWidth(0) * reader.getHeight(0) > 24_000_000)
                        throw ApiError.invalid("照片格式不符或超过 2400 万像素");
                    reader.read(0);
                    return "image/" + type;
                } finally { reader.dispose(); }
            } catch (IOException e) { throw ApiError.invalid("照片损坏，请重新选择"); }
        }
        if ("interview".equals(purpose)) return AttachmentPolicy.interview(file,ext);
        throw new ApiError.Failure(415, "INVALID_FORMAT", "不支持该文件类型或用途", Map.of());
    }
}
