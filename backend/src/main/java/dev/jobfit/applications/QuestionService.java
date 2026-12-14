package dev.jobfit.applications;

import dev.jobfit.files.FileService;
import dev.jobfit.shared.api.*;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;

@Service
@Transactional
class QuestionService {
    private final Records records;
    private final InterviewService interviews;
    QuestionService(Records records,InterviewService interviews) {
        this.records=records;
        this.interviews=interviews;
    }

    private List<Question> questions(UUID job,UUID round) {
        return records.em.createQuery("""
            select q from InterviewQuestion q join InterviewRound r on r.id=q.roundId
            where r.position is not null and
            """+(job!=null?" r.jobId=:id":" r.id=:id")+" order by r.position,q.attemptId,q.resultPos,q.id",Question.class)
            .setParameter("id",job!=null?job:round).getResultList();
    }

    Window<Question.View> list(UUID job,UUID round,UUID cursor,int limit) {
        var page=Records.page(questions(job,round),cursor,limit,q -> q.id);
        return new Window<>(page.items().stream().map(Question::view).toList(),page.nextCursor());
    }

    record Occurrence(UUID questionId,UUID roundId,int position,LocalDate interviewedOn) {}
    record Group(String key,String question,List<Occurrence> occurrences) {}
    Window<Group> groups(UUID job,UUID cursor,int limit) {
        var groups=new LinkedHashMap<String,Group>();
        for (var q:questions(job,null)) {
            var r=interviews.round(q.roundId,false);
            String name=q.question.replaceAll("(?U)\\s+"," ").trim().toLowerCase(Locale.ROOT);
            groups.computeIfAbsent(name,n -> new Group(FileService.digest(n.getBytes(StandardCharsets.UTF_8)),
                q.question,new ArrayList<>())).occurrences.add(new Occurrence(q.id,r.id,r.position,r.interviewedOn));
        }
        return Records.page(List.copyOf(groups.values()),cursor,limit,g -> g.occurrences.getFirst().questionId);
    }

    private Question.View read(UUID id) { return records.get(Question.class,id,false).view(); }

    Question.View save(UUID key,UUID round,UUID id,Changes c) {
        return records.write(id==null?"createQuestion":"updateQuestion",key,Arrays.asList(round,id,c),id==null?201:200,() -> {
            var q=id==null?new Question():records.get(Question.class,id,true);
            if (id==null) q.roundId=interviews.round(round,true).id;
            else c.checkVersion(q.version);
            q.apply(c);
            if (id==null) records.em.persist(q);
            else interviews.prune();
            return q.view();
        },Question.View::id,this::read);
    }

    void delete(UUID key,UUID id,Changes c) {
        records.remove("deleteQuestion",key,id,c,() -> {
            var q=records.get(Question.class,id,true);
            c.checkVersion(q.version);
            records.em.remove(q);
            interviews.prune();
        });
    }

    private static Integer index(Object value,Question q) {
        if (value==null) return null;
        if (value instanceof Integer i && i>=0 && i<q.followUps.size()) return i;
        throw ApiError.invalid("追问下标无效");
    }

    record Part(UUID id,Integer index) {}
    Question.View merge(UUID key,UUID round,Changes c) {
        c.allow("sources","merged","sourceMappings");
        return records.write("mergeQuestions",key,List.of(round,c),201,() -> {
            var result=new Question();
            result.roundId=interviews.round(round,true).id;
            result.apply(Records.objects(Collections.singletonList(c.fields().get("merged")),1,1).getFirst());
            var old=new LinkedHashMap<UUID,Question>();
            for (var item:Records.objects(c.fields().get("sources"),2,100)) {
                var q=records.get(Question.class,item.id("id",null),true);
                item.checkVersion(q.version);
                if (!round.equals(q.roundId) || old.put(q.id,q)!=null) throw ApiError.invalid("请选择同轮的不同问题");
            }
            var mapping=new HashMap<Part,Integer>();
            for (var m:Records.objects(c.fields().getOrDefault("sourceMappings",List.of()),0,1000)) {
                var src=old.get(m.id("sourceQuestionId",null));
                if (src==null) throw ApiError.invalid("映射来源无效");
                var part=new Part(src.id,index(m.fields().get("sourceFollowUpIndex"),src));
                if (mapping.containsKey(part)) throw ApiError.invalid("映射重复");
                mapping.put(part,index(m.fields().get("targetFollowUpIndex"),result));
            }
            var refs=new LinkedHashSet<Question.Source>();
            for (var q:old.values()) for (var s:q.sources) {
                var part=new Part(q.id,s.followUpIndex());
                String text=part.index==null?q.question:q.followUps.get(part.index);
                if (mapping.containsKey(part)) refs.add(s.mapped(mapping.get(part)));
                else if (text.equals(result.question)) refs.add(s.mapped(null));
                else if (result.followUps.contains(text)) refs.add(s.mapped(result.followUps.indexOf(text)));
            }
            if (refs.size()>100) throw ApiError.invalid("合并后引用超过 100 处");
            result.sources.addAll(refs);
            records.em.persist(result);
            old.values().forEach(records.em::remove);
            interviews.prune();
            return result.view();
        },Question.View::id,this::read);
    }

    List<UUID> accept(ApplicationTask.Unit u,Interview.Material m,JsonNode result) {
        var questions=result.path("questions");
        if (!m.id.toString().equals(result.path("materialRefId").asString("")) || !questions.isArray() || questions.size()>200)
            throw ApiError.invalid("问题列表无效");
        String text=m.textRevisionId==null?null:interviews.text(m.textRevisionId).text();
        int length=text==null?0:text.codePointCount(0,text.length());
        var ids=new ArrayList<UUID>();
        for (var row:questions) {
            var q=new Question();
            q.roundId=m.roundId;
            q.attemptId=u.attemptId;
            q.resultPos=ids.size();
            var fields=records.json.convertValue(row,new tools.jackson.core.type.TypeReference<Map<String,Object>>(){});
            var refs=Records.objects(fields.remove("sources"),text==null?0:1,100);
            q.apply(new Changes(fields));
            for (var ref:refs) {
                var range=Records.objects(Collections.singletonList(ref.fields().get("locator")),1,1).getFirst().fields();
                if (!m.id.equals(ref.id("materialRefId",null)) || !(range.get("startOffset") instanceof Integer start) ||
                    !(range.get("endOffset") instanceof Integer end) || start<0 || start>=end || end>length)
                    throw ApiError.invalid("文本定位无效");
                var source=new Question.Source(m.textRevisionId,start,end,index(ref.fields().get("followUpIndex"),q));
                if (!q.sources.contains(source)) q.sources.add(source);
            }
            records.em.persist(q);
            ids.add(q.id);
        }
        return ids;
    }
}
