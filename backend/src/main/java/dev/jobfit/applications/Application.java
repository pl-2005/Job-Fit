package dev.jobfit.applications;

import dev.jobfit.files.FileService;
import jakarta.persistence.*;
import java.time.LocalDate;
import java.util.*;

@Entity
class Application {
    @Id UUID id;
    UUID jobId;
    int version;
    LocalDate appliedOn;
    String channel,notes;

    @Entity(name="ApplicationFile")
    @Table(name="application_file")
    static class Attachment {
        @Id UUID id;
        UUID applicationId,assetId,finalId;
        String sourceKind,language,format;
        Integer versionNo;
        Entry entry() { return new Entry(id,sourceKind,finalId,versionNo,language,format,assetId); }
    }

    record Plan(UUID id,int expectedVersion,String appliedOn,String channel,String notes,List<Entry> files) {}
    record Entry(UUID id,String sourceKind,UUID finalId,Integer versionNo,String language,String format,UUID assetId) {
        Attachment attach(UUID applicationId) {
            var a=new Attachment();
            a.id=id;
            a.applicationId=applicationId;
            a.assetId=assetId;
            a.finalId=finalId;
            a.versionNo=versionNo;
            a.sourceKind=sourceKind;
            a.language=language;
            a.format=format;
            return a;
        }
    }
    record FileView(UUID id,String sourceKind,UUID finalId,Integer versionNo,String language,String format,FileService.Info file) {}
    record View(UUID id,UUID jobId,int version,LocalDate appliedOn,String channel,String notes,List<FileView> files) {}
}
