package dev.jobfit.profile;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

/** 提供资料设置、条目写入和历史修订读取接口。 */
@RestController
@RequestMapping("/api/v1/profile")
class ProfileController {
    private final ProfileService service;

    ProfileController(ProfileService service) {
        this.service = service;
    }

    record Create(String kind, int schemaVersion, Map<String, Object> data) {}
    record Edit(UUID expectedRevisionId, int schemaVersion, Map<String, Object> data) {}
    record Archive(UUID expectedRevisionId) {}
    static class Update {
        public int expectedVersion;
        public UUID avatarPhotoId;
        @com.fasterxml.jackson.annotation.JsonProperty(access=com.fasterxml.jackson.annotation.JsonProperty.Access.READ_ONLY)
        public boolean avatarProvided;
        public Map<String, Object> displayDefaults;

        @com.fasterxml.jackson.annotation.JsonSetter("avatarPhotoId")
        public void setAvatarPhotoId(UUID value) { avatarPhotoId = value; avatarProvided = true; }
        int expectedVersion() { return expectedVersion; }
        Map<String, Object> displayDefaults() { return displayDefaults; }
    }
    record Page(List<ProfileItem.Snapshot> items, String nextCursor) {}

    @GetMapping
    Profile.Snapshot get() {
        return service.get();
    }

    @PatchMapping
    Profile.Snapshot update(@RequestHeader("Idempotency-Key") UUID key, @RequestBody Update request) {
        return service.update(key, request);
    }

    @GetMapping("/items")
    Page list(@RequestParam(required=false) String kind, @RequestParam(required=false) String cursor,
              @RequestParam(defaultValue="25") int limit) {
        return service.list(kind, cursor, limit);
    }

    @GetMapping("/items/{id}/revisions/{revisionId}")
    ProfileItem.Snapshot revision(@PathVariable UUID id,@PathVariable UUID revisionId) {
        return service.history(id,revisionId);
    }

    @PostMapping("/items")
    @ResponseStatus(HttpStatus.CREATED)
    ProfileItem.Snapshot create(@RequestHeader("Idempotency-Key") UUID key, @RequestBody Create request) {
        return service.create(key, request);
    }

    @PutMapping("/items/{id}")
    ProfileItem.Snapshot edit(@RequestHeader("Idempotency-Key") UUID key, @PathVariable UUID id,
                              @RequestBody Edit request) {
        return service.edit(key, id, request);
    }

    @PostMapping("/items/{id}/archive")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void archive(@RequestHeader("Idempotency-Key") UUID key, @PathVariable UUID id, @RequestBody Archive request) {
        service.archive(key, id, request);
    }
}
