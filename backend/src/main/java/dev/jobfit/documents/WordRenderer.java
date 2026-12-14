package dev.jobfit.documents;

import static dev.jobfit.documents.DocumentRenderer.*;
import java.io.*;
import javax.imageio.ImageIO;
import org.apache.poi.util.Units;
import org.apache.poi.xwpf.usermodel.*;

final class WordRenderer {
    private static void paragraph(XWPFParagraph p,String style,String text) {
        p.setStyle(style);
        p.createRun().setText(text);
    }

    private static void header(XWPFDocument doc,Source source,byte[] photo) throws Exception {
        var personal=source.personal();
        if (photo==null) {
            if (!personal.name().isBlank()) paragraph(doc.createParagraph(),"Title",personal.name());
            for (var line:personal.lines()) paragraph(doc.createParagraph(),"Subtitle",line);
            return;
        }
        var table=doc.createTable(1,2);
        table.setWidth("100%");
        table.removeBorders();
        // Explicit column widths for readers that do not infer the grid from cell widths.
        var grid=table.getCTTbl().addNewTblGrid();
        long width=Math.round(172.0*1440/25.4); // A4 with the template's 19 mm side margins
        long portraitWidth=Math.round(width*.18);
        grid.addNewGridCol().setW(java.math.BigInteger.valueOf(width-portraitWidth));
        grid.addNewGridCol().setW(java.math.BigInteger.valueOf(portraitWidth));
        var info=table.getRow(0).getCell(0);
        var portrait=table.getRow(0).getCell(1);
        info.setWidth("82%");
        portrait.setWidth("18%");
        info.setVerticalAlignment(XWPFTableCell.XWPFVertAlign.CENTER);
        var first=info.getParagraphs().getFirst();
        if (!personal.name().isBlank()) paragraph(first,"Title",personal.name());
        for (var line:personal.lines()) paragraph(first.getRuns().isEmpty()?first:info.addParagraph(),"Subtitle",line);
        var im=ImageIO.read(new ByteArrayInputStream(photo));
        double scale=Math.min(62.0/im.getWidth(),78.0/im.getHeight());
        var p=portrait.getParagraphs().getFirst();
        p.setAlignment(ParagraphAlignment.RIGHT);
        p.createRun().addPicture(new ByteArrayInputStream(photo),Document.PICTURE_TYPE_PNG,"portrait.png",
            Units.toEMU(im.getWidth()*scale),Units.toEMU(im.getHeight()*scale));
    }

    static byte[] write(Source s,byte[] template,byte[] photo) throws Exception {
        var out=new ByteArrayOutputStream();
        var expected=new StringBuilder();
        try (var doc=new XWPFDocument(new ByteArrayInputStream(template))) {
            header(doc,s,photo);
            for (var part:s.sections()) {
                if (part.title()!=null) {
                    paragraph(doc.createParagraph(),"Heading1",part.title());
                    expected.append(part.title());
                }
                for (String line:part.text().split("\\R")) {
                    if (line.isBlank()) continue;
                    boolean bullet=line.matches("^\\s*[-•*]\\s+.*");
                    String text=bullet?line.replaceFirst("^\\s*[-•*]\\s+",""):line;
                    paragraph(doc.createParagraph(),bullet?"ListBullet":"Normal",text);
                    expected.append(text);
                }
            }
            doc.write(out);
        }
        try (var doc=new XWPFDocument(new ByteArrayInputStream(out.toByteArray()))) {
            var actual=new StringBuilder();
            doc.getParagraphs().forEach(p -> actual.append(p.getText()));
            if (expected.isEmpty() || !actual.toString().endsWith(expected.toString()) ||
                photo!=null && (doc.getAllPictures().isEmpty() ||
                    ImageIO.read(new ByteArrayInputStream(doc.getAllPictures().getFirst().getData()))==null))
                throw new IOException("Word 内容校验失败");
        }
        return out.toByteArray();
    }
}
