package dev.jobfit.jobs;

import dev.jobfit.shared.api.*;
import dev.jobfit.shared.command.CommandLog;
import java.util.*;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

@Service
@Transactional
public class JobService {
    private final JobRepository repository;
    private final CommandLog commands;
    private final ObjectMapper json;

    JobService(JobRepository repository, CommandLog commands, ObjectMapper json) {
        this.repository = repository;
        this.commands = commands;
        this.json = json;
    }

    Window<Company.View> companies(String query, UUID cursor, int limit) {
        return repository.companies(query, cursor, limit);
    }

    Company.View company(UUID key, UUID id, Changes input) {
        boolean create = id == null;
        if (create) input.allow("name","website","notes");
        else input.allow("expectedVersion","name","website","notes");
        return commands.execute(create ? "createCompany" : "updateCompany", key, Arrays.asList(id,input),
            create ? 201 : 200, () -> {
                var company = create ? new Company() : repository.get(Company.class,id,true);
                if (!create) input.checkVersion(company.version);
                company.name = input.required("name", company.name);
                company.website = input.httpUrl("website", company.website, "公司官网");
                company.notes = input.text("notes", company.notes, 50000);
                company.version++;
                try {
                    repository.save(company);
                } catch (DataIntegrityViolationException e) {
                    throw new ApiError.Failure(409,"COMPANY_NAME_CONFLICT","已有同名公司，请直接选择或更换名称",Map.of());
                }
                return company.view();
            }, Company.View::id, ref -> repository.get(Company.class,json.readValue(ref,UUID.class),false).view());
    }

    void delete(UUID key,UUID id,Changes input,boolean company) {
        input.allow("expectedVersion");
        commands.execute(company?"deleteCompany":"deleteJob",key,List.of(id,input),204,() -> {
            if (company) {
                var row=repository.forDeletion(Company.class,id);
                input.checkVersion(row.version);
                if (row.jobCount>0) throw new ApiError.Failure(409,"COMPANY_NOT_EMPTY",
                    "请先清理公司下的职位",Map.of("jobCount",row.jobCount));
                repository.delete(row);
            } else {
                var row=repository.forDeletion(Job.class,id);
                input.checkVersion(row.version);
                if (!row.dependencies().empty()) throw new ApiError.Failure(409,"JOB_NOT_EMPTY",
                    "职位仍有关联数据，请刷新后先清理子项",Map.of("dependencies",row.dependencies()));
                repository.delete(row);
            }
            return id;
        },v -> v,ref -> id);
    }

    Window<Job.View> jobs(UUID companyId, String status, UUID cursor, int limit) {
        return repository.jobs(companyId,status,cursor,limit);
    }

    Job.View get(UUID id) {
        var job = repository.get(Job.class,id,false);
        return job.view(repository.jd(job));
    }

    public void lock(UUID id) { repository.get(Job.class,id,true); }

    public void firstApplication(UUID id) {
        var job = repository.get(Job.class,id,true);
        if ("not_applied".equals(job.status)) job.apply(new Changes(Map.of("status","applied")));
    }

    public record Description(UUID revisionId, String body) {}

    public Description description(UUID id) {
        var job = repository.get(Job.class,id,true);
        if (job.currentJdRevisionId == null) throw ApiError.invalid("请先补充 JD");
        return new Description(job.currentJdRevisionId,repository.jd(job));
    }

    public void requireDescription(UUID id) {
        if (repository.get(Job.class,id,true).currentJdRevisionId == null)
            throw ApiError.invalid("请先在职位中补充岗位描述（JD）");
    }

    Job.View job(UUID key, UUID id, Changes input) {
        boolean create = id == null;
        if (create) input.allow("companyId","title","location","url","notes","jd");
        else input.allow("expectedVersion","companyId","title","location","url","notes","jd","status");
        return commands.execute(create ? "createJob" : "updateJob", key, Arrays.asList(id,input),
            create ? 201 : 200, () -> {
                var job = create ? new Job() : repository.get(Job.class,id,true);
                if (!create) input.checkVersion(job.version);
                job.companyId = input.id("companyId",job.companyId);
                if (job.companyId == null) throw ApiError.invalid("请选择公司");
                repository.get(Company.class,job.companyId,true);
                job.apply(input);
                String body = input.text("jd", repository.jd(job), 100000);
                repository.save(job,body);
                return job.view(body);
            }, Job.View::id, ref -> get(json.readValue(ref,UUID.class)));
    }
}
