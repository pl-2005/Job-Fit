import java.io.*;
import java.nio.file.*;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.apache.poi.hssf.usermodel.HSSFWorkbook;
import org.apache.poi.hslf.usermodel.HSLFSlideShow;
import org.apache.poi.xslf.usermodel.XMLSlideShow;
import org.apache.pdfbox.pdmodel.*;

class ImportFixtures {
    public static void main(String[] args) throws Exception {
        var dir = Files.createDirectories(Path.of(args[0]));
        try (var doc = new XWPFDocument(); var out = Files.newOutputStream(dir.resolve("data.docx"))) {
            doc.createParagraph().createRun().setText("Java");
            doc.createTable(1,1).getRow(0).getCell(0).setText("SQL");
            doc.write(out);
        }
        try (var book = new HSSFWorkbook(); var out = Files.newOutputStream(dir.resolve("data.xls"))) {
            book.createSheet("Skills").createRow(1).createCell(3).setCellValue("SQL");
            book.write(out);
        }
        try (var book = new XSSFWorkbook(); var out = Files.newOutputStream(dir.resolve("data.xlsx"))) {
            book.createSheet("Skills").createRow(1).createCell(3).setCellValue("SQL");
            book.write(out);
        }
        try (var slides = new HSLFSlideShow(); var out = Files.newOutputStream(dir.resolve("data.ppt"))) {
            slides.createSlide().createTextBox().setText("Java");
            slides.write(out);
        }
        try (var slides = new XMLSlideShow(); var out = Files.newOutputStream(dir.resolve("data.pptx"))) {
            slides.createSlide().createTextBox().setText("Java");
            slides.write(out);
        }
        try (var pdf = new PDDocument()) {
            pdf.addPage(new PDPage());
            pdf.save(dir.resolve("data.pdf").toFile());
        }
    }
}
