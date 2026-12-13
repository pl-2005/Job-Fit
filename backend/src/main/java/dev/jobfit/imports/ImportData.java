package dev.jobfit.imports;

import dev.jobfit.files.FileService;
import dev.jobfit.shared.api.ApiError;
import jakarta.persistence.*;
import java.time.Instant;
import java.util.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** 定义导入批次、来源、文本修订和候选的持久化结构。 */
final class ImportData {
    @MappedSuperclass
    static abstract class Row {
        @Id UUID id = UUID.randomUUID();
        int version = 1;

        void check(int expected) {
            if (version != expected) throw conflict();
        }
    }

    static ApiError.Failure conflict() {
        return new ApiError.Failure(409,"REVISION_CONFLICT","资料或导入内容已变化，请重新核对",Map.of());
    }

    @Entity(name="ImportBatch")
    @Table(name="import_batch")
    static class Batch extends Row {
        UUID profileId;
        String state = "open";
        void editable() {
            if (!Set.of("open","review").contains(state)) throw conflict();
        }
    }

    @Entity(name="ImportSource")
    @Table(name="import_source")
    static class Source {
        @Id UUID id = UUID.randomUUID();
        UUID batchId;
        UUID assetId;
        String pastedText;
        int position;
        String state;
        Instant removedAt;

        void summarize(List<Unit> units) {
            state = units.stream().allMatch(u -> u.state.equals("skipped")) ? "skipped" :
                units.stream().allMatch(u -> u.state.equals("failed")) ? "failed" :
                units.stream().anyMatch(u -> Set.of("failed","needs_ocr").contains(u.state)) ? "partial" : "ready";
        }
    }

    @Entity(name="ImportUnit")
    @Table(name="import_unit")
    static class Unit extends Row {
        UUID sourceId;
        int position;
        @JdbcTypeCode(SqlTypes.JSON) Map<String,Object> locator;
        String state;
        UUID currentTextRevisionId;
        String origin;

        Revision revise(String text, String from) {
            var r = new Revision();
            currentTextRevisionId = r.id;
            r.unitId = id;
            r.body = text;
            r.revisionNo = version;
            r.origin = origin = from;
            state = "ready";
            return r;
        }
    }

    @Entity(name="ImportTextRevision")
    @Table(name="import_text_revision")
    static class Revision {
        @Id UUID id = UUID.randomUUID();
        UUID unitId;
        int revisionNo;
        String body;
        String origin;
    }

    @Entity(name="ImportCandidate")
    @Table(name="import_candidate")
    static class Candidate extends Row {
        UUID batchId;
        String kind;
        @JdbcTypeCode(SqlTypes.JSON) Map<String,Object> extracted;
        @JdbcTypeCode(SqlTypes.JSON) Map<String,Object> corrected;
        UUID conflictRevisionId;
        String decision;
        @JdbcTypeCode(SqlTypes.JSON) List<String> decisionFieldPaths = List.of();
        String disposition = "pending";
        UUID appliedRevisionId;

        Map<String,Object> value() { return corrected == null ? extracted : corrected; }
    }

    record BatchView(UUID id, int version, String state, List<SourceView> sources) {}
    record SourceView(UUID id, FileService.Info asset, String pastedText, List<UnitView> units,
                      String state, ApiError error) {}
    record UnitView(UUID id, int version, Map<String,Object> locator, String text, String state,
                    ApiError error, UUID currentTextRevisionId) {}
    record TextView(UUID id, UUID unitId, String text) {}
    record Evidence(UUID unitId, Map<String,Object> locator, UUID textRevisionId) {}
    record CandidateView(UUID id, int version, String kind, Map<String,Object> extracted,
        Map<String,Object> corrected, Map<String,Object> oldValue, UUID conflictRevisionId,
        String decision, List<Evidence> sources, String disposition, List<String> fieldPaths) {}

    record Choice(UUID candidateId, int expectedVersion, String decision, Map<String,Object> corrected,
                  UUID expectedConflictRevisionId, List<String> fieldPaths) {}
    record Apply(int expectedVersion, List<Choice> choices) {}
    record Create(List<UUID> fileIds, String pastedText) {}
    record Change(int expectedVersion, List<UUID> addFileIds, String addPastedText, List<UUID> removeSourceIds) {}
    record Edit(int expectedVersion, String action, String text) {}
    record Local(int expectedVersion, List<UUID> unitIds) {}
    record Version(int expectedVersion) {}
    record Parsed(UUID file, String paste, List<DocumentReader.Part> parts) {}
}
