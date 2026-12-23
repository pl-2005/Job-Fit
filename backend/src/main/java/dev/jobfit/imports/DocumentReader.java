package dev.jobfit.imports;

import dev.jobfit.files.FileService;
import dev.jobfit.shared.api.ApiError;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.charset.*;
import java.util.*;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.rendering.PDFRenderer;
import org.apache.pdfbox.text.PDFTextStripper;
import org.apache.poi.hwpf.HWPFDocument;
import org.apache.poi.sl.usermodel.*;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.WorkbookFactory;
import org.apache.poi.xwpf.usermodel.*;
import org.springframework.stereotype.Component;
import javax.imageio.ImageIO;

/** 将导入材料解析成带原文定位的单元，并按需渲染 PDF 扫描页。 */
@Component
public class DocumentReader {
    record Part(Map<String,Object> locator, String text, String state) {}
    private final FileService files;

    DocumentReader(FileService files) { this.files = files; }

    /** 去除解析文本首尾的空白（含全角空格、不换行空格与 BOM）。 */
    static String trim(String text) {
        int start = 0, end = text.length();
        while (start < end && blank(text.charAt(start))) start++;
        while (end > start && blank(text.charAt(end-1))) end--;
        return text.substring(start,end);
    }

    private static boolean blank(char c) {
        return Character.isWhitespace(c) || Character.isSpaceChar(c) || c == 0xFEFF;
    }

    private static class Parts {
        final List<Part> parts = new ArrayList<>();
        int length;

        void add(Map<String,Object> locator, String text) {
            if (text == null) return;
            text = trim(text.replace("\0",""));
            if (text.isEmpty()) return;
            if (text.length() > 100000 || parts.size() >= 10000 || (length += text.length()) > 1000000)
                throw new IllegalArgumentException("Oversized input");
            parts.add(new Part(locator,text,"ready"));
        }

        void lines(String text) {
            int pos = 1;
            for (String line : text.split("\\R")) add(Map.of("paragraph",pos++),line);
        }

        void word(InputStream in) throws IOException {
            try (var doc = new XWPFDocument(in)) {
                int pos = 1;
                for (var block : doc.getBodyElements()) {
                    if (block instanceof XWPFParagraph p) add(Map.of("paragraph",pos++),p.getText());
                    if (block instanceof XWPFTable table) {
                        for (var row : table.getRows()) {
                            var text = row.getTableCells().stream().map(XWPFTableCell::getText).toList();
                            add(Map.of("paragraph",pos++),String.join("\t",text));
                        }
                    }
                }
            }
        }

        void workbook(InputStream in) throws IOException {
            try (var book = WorkbookFactory.create(in)) {
                var formatter = new DataFormatter(Locale.CHINA);
                formatter.setUseCachedValuesForFormulaCells(true);
                for (Sheet sheet : book) for (Row row : sheet) {
                    List<String> values = new ArrayList<>();
                    String first = null, last = null;
                    for (Cell cell : row) {
                        String value = formatter.formatCellValue(cell);
                        if (value.isBlank()) continue;
                        if (first == null) first = cell.getAddress().formatAsString();
                        last = cell.getAddress().formatAsString();
                        values.add(value);
                    }
                    if (first != null) add(Map.of("sheet",sheet.getSheetName(),"cellRange",first+":"+last),
                        String.join("\t",values));
                }
            }
        }

        void shapes(ShapeContainer<?,?> container, int slide) {
            for (var shape : container.getShapes()) {
                if (shape instanceof TextShape<?,?> t) add(Map.of("slide",slide),t.getText());
                if (shape instanceof GroupShape<?,?> group) shapes(group,slide);
                if (shape instanceof TableShape<?,?> table)
                    for (int r=0; r<table.getNumberOfRows(); r++)
                        for (int c=0; c<table.getNumberOfColumns(); c++) {
                            var cell = table.getCell(r,c);
                            if (cell != null) add(Map.of("slide",slide),cell.getText());
                        }
            }
        }

        void pdf(InputStream in) throws IOException {
            try (var doc = Loader.loadPDF(in.readAllBytes())) {
                if (doc.getNumberOfPages() > 500) throw new IOException();
                var stripper = new PDFTextStripper();
                for (int n=1; n<=doc.getNumberOfPages(); n++) {
                    Map<String,Object> at = Map.of("page",n);
                    stripper.setStartPage(n);
                    stripper.setEndPage(n);
                    try {
                        String value = stripper.getText(doc);
                        if (value.isBlank()) parts.add(new Part(at,null,"needs_ocr"));
                        else add(at,value);
                    } catch (IOException e) { parts.add(new Part(at,null,"failed")); }
                }
            }
        }
    }

    byte[] scan(UUID assetId, int page) {
        try (var in = files.open(assetId); PDDocument doc = Loader.loadPDF(in.readAllBytes())) {
            var box = doc.getPage(page-1).getCropBox();
            float scale = Math.min(2f, 1800f / Math.max(box.getWidth(),box.getHeight()));
            if (!(scale > 0) || box.getWidth() <= 0 || box.getHeight() <= 0) throw new IOException();
            var out = new ByteArrayOutputStream();
            ImageIO.write(new PDFRenderer(doc).renderImage(page-1,scale),"png",out);
            return out.toByteArray();
        } catch (IOException e) { throw ApiError.invalid("无法渲染扫描页，请手工补录"); }
    }

    public String archiveText(UUID file) {
        return parse(file,null,"generated").stream().map(Part::text).filter(Objects::nonNull)
            .collect(java.util.stream.Collectors.joining("\n"));
    }

    List<Part> read(UUID file, String paste) {
        return parse(file,paste,"import");
    }

    private List<Part> parse(UUID file,String paste,String purpose) {
        Parts result = new Parts();
        try {
            if (file == null) result.lines(paste);
            else {
                var info = files.info(file);
                if (!purpose.equals(info.purpose())) throw ApiError.invalid("请选择导入文件");
                String name = info.name().toLowerCase(Locale.ROOT);
                try (var in = new BufferedInputStream(files.open(file))) {
                    switch (name.substring(name.lastIndexOf('.')+1)) {
                        case "txt","md" -> {
                            byte[] bytes = in.readAllBytes();
                            boolean utf16 = bytes.length >= 2 && ((bytes[0]==-1 && bytes[1]==-2) || (bytes[0]==-2 && bytes[1]==-1));
                            var charset = utf16 ? StandardCharsets.UTF_16 : StandardCharsets.UTF_8;
                            result.lines(charset.newDecoder().decode(ByteBuffer.wrap(bytes)).toString().replaceFirst("^\ufeff",""));
                        }
                        case "docx" -> result.word(in);
                        case "doc" -> {
                            try (var doc = new HWPFDocument(in)) {
                                var range = doc.getRange();
                                for (int n=0;n<range.numParagraphs();n++)
                                    result.add(Map.of("paragraph",n+1),range.getParagraph(n).text().replace((char)7,' '));
                            }
                        }
                        case "xls","xlsx" -> result.workbook(in);
                        case "ppt","pptx" -> {
                            try (var slides = SlideShowFactory.create(in)) {
                                int n=0;
                                for (var slide : slides.getSlides()) {
                                    n++;
                                    try { result.shapes(slide,n); }
                                    catch (RuntimeException ex) { result.parts.add(new Part(Map.of("slide",n),null,"failed")); }
                                }
                            }
                        }
                        case "pdf" -> result.pdf(in);
                    }
                }
            }
            if (!result.parts.isEmpty()) return result.parts;
        } catch (ApiError.Failure failure) { throw failure; }
        catch (Exception ignored) { /* Preserve other sources and allow manual correction. */ }
        return List.of(new Part(Map.of("paragraph",1),null,"failed"));
    }
}
