package dev.jobfit.imports;

import static dev.jobfit.imports.ImportData.*;
import dev.jobfit.profile.ProfileImports;
import dev.jobfit.shared.api.ApiError;
import dev.jobfit.shared.command.CommandLog;
import java.time.Instant;
import java.util.*;
import java.util.function.Supplier;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.ObjectMapper;

/** 管理导入批次与来源，校验批次版本并协调单元修订和候选失效。 */
@Service
class ImportService {
    private final ImportRepository repo;
    private final Candidates candidates;
    private final DocumentReader reader;
    private final ProfileImports profiles;
    private final CommandLog commands;
    private final TransactionTemplate tx;
    private final ObjectMapper json;

    ImportService(Candidates candidates, ImportRepository repo, DocumentReader reader, ProfileImports profiles, CommandLog commands,
                  TransactionTemplate tx, ObjectMapper json) {
        this.repo = repo;
        this.candidates = candidates;
        this.reader = reader;
        this.profiles = profiles;
        this.commands = commands;
        this.tx = tx;
        this.json = json;
    }

    private List<Parsed> parse(List<UUID> ids, String text) {
        var result = new ArrayList<Parsed>();
        if (ids != null) {
            if (ids.size() > 100 || ids.stream().anyMatch(Objects::isNull) || new HashSet<>(ids).size()!=ids.size())
                throw ApiError.invalid("文件数量过多或重复");
            for (UUID id : ids) result.add(new Parsed(id,null,reader.read(id,null)));
        }
        if (text != null) {
            checkText(text);
            result.add(new Parsed(null,text,reader.read(null,text)));
        }
        return result;
    }

    static void checkText(String value) {
        if (value == null || value.isBlank() || value.length()>100000 || value.contains("\0"))
            throw ApiError.invalid("需要 1–100000 字符的有效文本");
    }

    BatchView apply(UUID key, UUID id, Apply body) {
        return write("applyCandidates",key,List.of(id,body),() -> candidates.apply(id,body));
    }

    private BatchView write(String operation, UUID key, Object input, Supplier<Batch> action) {
        return tx.execute(status -> commands.execute(operation,key,input,operation.equals("createImport") ? 201 : 200,
            () -> repo.view(action.get().id),BatchView::id,ref -> repo.view(json.readValue(ref,UUID.class))));
    }

    BatchView create(UUID key, Create input) {
        var parsed = parse(input.fileIds(),input.pastedText());
        if (parsed.isEmpty()) throw ApiError.invalid("请选择文件或粘贴文字");
        return write("createImport",key,input,() -> {
            var batch = new Batch();
            batch.profileId = profiles.owner();
            repo.persist(batch);
            repo.append(batch.id,parsed);
            return batch;
        });
    }

    BatchView change(UUID key, UUID id, Change input) {
        var parsed = parse(input.addFileIds(),input.addPastedText());
        return write("editImportSources",key,List.of(id,input),() -> {
            var batch = repo.lock(id);
            batch.check(input.expectedVersion());
            if (input.removeSourceIds()!=null) for (UUID source : input.removeSourceIds()) {
                repo.source(id,source).removedAt = Instant.now();
                for (var u : repo.units(source)) repo.invalidate(u.id);
            }
            repo.append(id,parsed);
            if (repo.sources(id).size()>1000) throw ApiError.invalid("来源数量超限");
            batch.version++;
            batch.state = "open";
            return batch;
        });
    }

    BatchView edit(UUID key, UUID id, UUID unitId, Edit input) {
        return write("editImportUnit",key,List.of(id,unitId,input),() -> {
            var batch = repo.lock(id);
            var u = repo.get(Unit.class,unitId);
            var source = repo.source(id,u.sourceId);
            u.check(input.expectedVersion());
            repo.invalidate(unitId);
            u.version++;
            if ("skip".equals(input.action())) u.state = "skipped";
            else if ("correct".equals(input.action())) {
                checkText(input.text());
                repo.persist(u.revise(input.text(),"manual"));
            } else throw ApiError.invalid("操作无效");
            source.summarize(repo.units(source.id));
            batch.version++;
            batch.state = "open";
            return batch;
        });
    }

    void discard(UUID key, UUID id, Version input) {
        tx.executeWithoutResult(s -> commands.execute("discardImport",key,List.of(id,input),204,() -> {
            var batch = repo.lock(id);
            batch.check(input.expectedVersion());
            batch.state = "discarded";
            batch.version++;
            repo.invalidateBatch(id);
            return id;
        },x -> x,ref -> id));
    }

    BatchView local(UUID key,UUID id,Local input) {
        return write("localReview",key,List.of(id,input),() -> {
            var b = repo.lock(id);
            b.check(input.expectedVersion());
            if (input.unitIds()==null || input.unitIds().isEmpty() || input.unitIds().size()>1000)
                throw ApiError.invalid("请选择 1–1000 条可用文字");
            for (var unitId : new LinkedHashSet<>(input.unitIds())) {
                var u = repo.get(Unit.class,unitId);
                repo.source(id,u.sourceId);
                if (!"ready".equals(u.state)) throw conflict();
                if (repo.hasCandidate(u.currentTextRevisionId)) continue;
                for (var proposal : LocalReview.from(unitId,text(u.currentTextRevisionId).text()))
                    candidates.add(id,proposal,Set.of(unitId));
            }
            b.version++;
            b.state = "review";
            return b;
        });
    }

    BatchView batch(UUID id) { return repo.view(id); }

    byte[] scan(UUID id,UUID unit) {
        var u = repo.get(Unit.class,unit);
        var source = repo.source(id,u.sourceId);
        if (!u.state.equals("needs_ocr")) throw ApiError.missing();
        return reader.scan(source.assetId,(int)u.locator.get("page"));
    }

    TextView text(UUID id) {
        var r = repo.get(Revision.class,id);
        return new TextView(r.id,r.unitId,r.body);
    }
}
