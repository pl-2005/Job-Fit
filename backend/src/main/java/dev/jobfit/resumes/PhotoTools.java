package dev.jobfit.resumes;

import dev.jobfit.files.FileService;
import dev.jobfit.shared.api.ApiError;
import java.io.*;
import java.util.*;
import javax.imageio.ImageIO;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

@Component
class PhotoTools {
    private final JdbcClient db;
    private final FileService files;

    PhotoTools(JdbcClient db,FileService files) {
        this.db=db;
        this.files=files;
    }

    Map<String,Object> list(String query,int offset,int limit) {
        var rows=db.sql("""
            select p.id,p.label,a.id asset,a.name,a.mime_type,a.byte_size,a.created_at,
                coalesce(f.avatar_photo_id=p.id,false) avatar,
                (select count(*) from resume r where r.photo_id=p.id) resumes,
                (select count(*) from document_final d where d.photo_asset_id=a.id) finals,
                (select count(*) from pdf_draft b join draft_revision d on d.id=b.current_revision_id
                 join document_final w on w.id=b.word_final_id where d.pdf_header->>'showPhoto'='true'
                 and coalesce((d.pdf_header->>'photoId')::uuid=p.id,w.photo_asset_id=a.id)) pdfs,
                count(*) over() total
            from profile_photo p join file_asset a on a.id=p.asset_id join profile f on f.id=p.profile_id
            where p.archived_at is null and strpos(lower(p.label||' '||a.name),lower(?))>0
            order by a.created_at desc,p.id limit ? offset ?""").params(query.strip(),limit,offset).query().listOfRows();
        long total=rows.isEmpty()?0:((Number)rows.getFirst().get("total")).longValue();
        var matches=new ArrayList<Map<String,Object>>();
        for (var row:rows) {
            var item=new LinkedHashMap<>(row);
            item.remove("total");
            var asset=(UUID)item.remove("asset");
            // Read only image headers for dimensions. No image content in a list response.
            try (var in=files.open(asset); var stream=ImageIO.createImageInputStream(in)) {
                var readers=ImageIO.getImageReaders(stream);
                if (readers.hasNext()) {
                    var reader=readers.next();
                    try {
                        reader.setInput(stream);
                        item.put("width",reader.getWidth(0));
                        item.put("height",reader.getHeight(0));
                    } finally { reader.dispose(); }
                }
            } catch (IOException | RuntimeException e) { item.put("dimensionsUnavailable",true); }
            matches.add(item);
        }
        return Map.of("matches",matches,"total",total,"more",offset+matches.size()<total);
    }

    Map<String,Object> read(UUID id) {
        var asset=db.sql("select asset_id from profile_photo where id=? and archived_at is null")
            .param(id).query(UUID.class).optional().orElseThrow(ApiError::missing);
        return Map.of("photoId",id,"mime",files.info(asset).mimeType(),
            "image",Base64.getEncoder().encodeToString(files.verified(asset)));
    }
}
