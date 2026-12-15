package dev.jobfit.profile;

import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

/** 提供照片库的分页读取、添加和归档接口。 */
@RestController
@RequestMapping("/api/v1/profile/photos")
class PhotoController {
    private final PhotoService photos;
    PhotoController(PhotoService photos) { this.photos = photos; }

    @GetMapping
    PhotoService.Page list(@RequestParam(required=false) UUID cursor, @RequestParam(defaultValue="25") int limit) {
        return photos.list(cursor,limit);
    }

    @GetMapping("/{id}")
    PhotoService.View get(@PathVariable UUID id) {
        return photos.get(id);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    PhotoService.View create(@RequestHeader("Idempotency-Key") UUID key, @RequestBody PhotoService.Create input) {
        return photos.create(key,input);
    }

    @PostMapping("/{id}/archive")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void archive(@RequestHeader("Idempotency-Key") UUID key, @PathVariable UUID id) {
        photos.archive(key,id);
    }
}
