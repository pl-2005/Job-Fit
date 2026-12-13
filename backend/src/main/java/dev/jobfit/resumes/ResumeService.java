package dev.jobfit.resumes;

import dev.jobfit.jobs.JobService;
import dev.jobfit.profile.ResumeMaterials;
import dev.jobfit.shared.api.*;
import dev.jobfit.shared.command.CommandLog;
import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

@Service
@Transactional
class ResumeService {
    private final ResumeRepository repository;
    private final ResumeMaterials materials;
    private final JobService jobs;
    private final CommandLog commands;
    private final ObjectMapper json;

    ResumeService(ResumeRepository repository, ResumeMaterials materials, JobService jobs,
                  CommandLog commands, ObjectMapper json) {
        this.repository = repository;
        this.materials = materials;
        this.jobs = jobs;
        this.commands = commands;
        this.json = json;
    }

    Window<Resume.View> list(UUID jobId, UUID cursor, int limit) {
        return repository.list(jobId,cursor,limit);
    }

    Resume.View get(UUID id) { return repository.get(id,false).view(); }

    ResumeMaterials.PhotoOptions options(UUID id) {
        return materials.options(repository.get(id,false).photoId);
    }

    private Resume start(Changes input) {
        var resume = new Resume();
        resume.jobId = input.id("jobId",null);
        if (resume.jobId != null) jobs.requireDescription(resume.jobId);
        if (!(input.fields().get("languages") instanceof List<?> codes) || codes.isEmpty() || codes.size() > 2 ||
                codes.stream().anyMatch(code -> !"zh-CN".equals(code) && !"en".equals(code)) ||
                new HashSet<>(codes).size() != codes.size())
            throw ApiError.invalid("请选择中文、英文或中英文");
        if (codes.contains("zh-CN")) resume.addLanguage("zh-CN");
        if (codes.contains("en")) resume.addLanguage("en");
        return resume;
    }

    @SuppressWarnings("unchecked")
    private void configure(Resume resume, Changes input) {
        resume.title = input.required("title",resume.title);
        var fields = input.fields();
        if (fields.containsKey("itemIds")) {
            if (!(fields.get("itemIds") instanceof List<?> values) || values.size() > 100)
                throw ApiError.invalid("请选择不超过 100 条资料");
            var ids = values.stream().map(Changes::uuid).toList();
            materials.checkItems(ids);
            resume.itemIds.clear();
            resume.itemIds.addAll(ids);
        }
        if (fields.containsKey("displayOptions")) {
            if (!(fields.get("displayOptions") instanceof Map<?,?> options))
                throw ApiError.invalid("请检查展示选项");
            resume.displayOptions = materials.display((Map<String,Object>)options);
        } else if (resume.displayOptions == null) {
            resume.displayOptions = materials.display(null);
        }
        var photo = input.id("photoId",resume.photoId);
        if (photo != null && !photo.equals(resume.photoId)) materials.checkPhoto(photo);
        resume.photoId = photo;
        resume.version++;
        resume.updatedAt = Instant.now();
    }

    Resume.View save(UUID key, UUID id, Changes input) {
        boolean create = id == null;
        if (create) input.allow("title","jobId","languages","photoId","itemIds","displayOptions");
        else input.allow("expectedVersion","title","photoId","itemIds","displayOptions");
        return commands.execute(create ? "createResume" : "updateResume",key,Arrays.asList(id,input),
            create ? 201 : 200, () -> {
                var resume = create ? start(input) : repository.get(id,true);
                if (!create) input.checkVersion(resume.version);
                configure(resume,input);
                if (create) repository.create(resume);
                return resume.view();
            },Resume.View::id,ref -> get(json.readValue(ref,UUID.class)));
    }

    void delete(UUID key, UUID id, Changes input) {
        input.allow("expectedVersion");
        commands.execute("deleteResume",key,List.of(id,input),204,() -> {
            var resume = repository.get(id,true);
            input.checkVersion(resume.version);
            repository.delete(resume);
            return id;
        },result -> result,ref -> id);
    }
}
