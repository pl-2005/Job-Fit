package dev.jobfit.files;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

/** 提供文件上传与内容读取的 HTTP 入口。 */
@RestController
@RequestMapping("/api/v1/files")
class FileController {
    private final FileService files;
    FileController(FileService files) { this.files = files; }

    @PostMapping(consumes = "multipart/form-data")
    @ResponseStatus(HttpStatus.CREATED)
    FileService.Info upload(@RequestHeader("Idempotency-Key") UUID key, @RequestParam String purpose,
                            @RequestParam MultipartFile file) throws IOException {
        return files.upload(key,purpose,file);
    }

    @GetMapping("/{id}/content")
    ResponseEntity<InputStreamResource> download(@PathVariable UUID id,@RequestHeader(value="Range",required=false) String range) {
        var info = files.info(id);
        boolean media = info.mimeType().startsWith("audio/") || info.mimeType().startsWith("video/");
        if (media && range!=null && range.matches("bytes=([0-9]+-[0-9]*|-[0-9]+)")) {
            try {
                var part = HttpRange.parseRanges(range).getFirst();
                long size=info.byteSize(), start=part.getRangeStart(size), end=part.getRangeEnd(size);
                if (start>=size || start>end) return ResponseEntity.status(416)
                    .header("Content-Range","bytes */"+size).build();
                return ResponseEntity.status(206).header("Accept-Ranges","bytes")
                    .header("Content-Range","bytes "+start+"-"+end+"/"+size)
                    .contentType(MediaType.parseMediaType(info.mimeType())).contentLength(end-start+1)
                    .body(new InputStreamResource(files.range(id,start,end-start+1)));
            } catch (IllegalArgumentException invalid) { /* 忽略格式无效的 Range */ }
        }
        boolean inline = media || "photo".equals(info.purpose()) || ("generated".equals(info.purpose()) &&
            "application/pdf".equals(info.mimeType()));
        var disposition = inline ? ContentDisposition.inline() : ContentDisposition.attachment();
        return ResponseEntity.ok().header("Accept-Ranges",media?"bytes":"none").contentType(MediaType.parseMediaType(info.mimeType()))
            .contentLength(info.byteSize()).header(HttpHeaders.CONTENT_DISPOSITION,
                disposition.filename(info.name(), StandardCharsets.UTF_8).build().toString())
            .body(new InputStreamResource(files.open(id)));
    }
}
