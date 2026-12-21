package dev.jobfit.documents;

import static dev.jobfit.documents.DocumentRenderer.*;
import com.microsoft.playwright.*;
import com.microsoft.playwright.options.Media;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.text.Normalizer;
import java.util.*;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.text.PDFTextStripper;

final class PdfRenderer {
    record Output(byte[] bytes,int pages,Object measurements) {}

    private static Browser launch(Playwright playwright) {
        var options=new BrowserType.LaunchOptions().setHeadless(true);
        String executable=System.getenv("JOBFIT_CHROMIUM");
        if (executable!=null && !executable.isBlank()) options.setExecutablePath(Path.of(executable));
        else if (Files.isExecutable(Path.of("C:/Program Files/Google/Chrome/Application/chrome.exe")))
            options.setChannel("chrome");
        return playwright.chromium().launch(options);
    }

    static Output write(Source s,byte[] template,byte[] photo,List<Issue> issues) throws IOException {
        var data=new HashMap<String,Object>();
        data.put("key",s.key());
        data.put("language",s.language());
        data.put("layout",s.layout());
        data.put("name",s.personal().name());
        data.put("lines",s.personal().lines());
        data.put("sections",s.sections().stream().map(p -> List.of(Objects.toString(p.title(),""),p.text())).toList());
        if (photo!=null) data.put("photo","data:image/png;base64,"+Base64.getEncoder().encodeToString(photo));
        byte[] bytes;
        int pages;
        Object measurements;
        try (var playwright=Playwright.create(new Playwright.CreateOptions().setEnv(
                 Map.of("PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD","1")));
             var browser=launch(playwright)) {
            var page=browser.newPage();
            page.route("**/*",Route::abort);
            page.emulateMedia(new Page.EmulateMediaOptions().setMedia(Media.PRINT));
            page.setContent(new String(template,StandardCharsets.UTF_8));
            pages=((Number)page.evaluate("data => window.compose(data)",data)).intValue();
            measurements=page.evaluate("""
                () => Array.from(document.querySelectorAll('main'), (main,index) => {
                  const box=main.getBoundingClientRect()
                  const blocks=Array.from(main.children, element => {
                    const rect=element.getBoundingClientRect()
                    return [element.tagName,Math.round(rect.left),Math.round(rect.top-box.top),
                            Math.round(rect.width),Math.round(rect.height)]
                  })
                  const used=main.lastElementChild?.getBoundingClientRect().bottom-box.top || 0
                  return {page:index+1,contentHeight:Math.round(used),availableHeight:Math.round(box.height),
                          bottomFreePercent:Math.round(100*(1-used/box.height)),blocks}
                })
                """);
            bytes=page.pdf(new Page.PdfOptions().setPreferCSSPageSize(true).setPrintBackground(true));
        }
        try (var pdf=Loader.loadPDF(bytes)) {
            if (pdf.getNumberOfPages()!=pages || pages<1) throw new IOException("分页校验失败");
            var stripper=new PDFTextStripper();
            stripper.setSuppressDuplicateOverlappingText(false);
            var actual=characters(stripper.getText(pdf));
            var expected=new StringBuilder(s.personal().name());
            s.personal().lines().forEach(expected::append);
            for (var part:s.sections()) expected.append(Objects.toString(part.title(),"")).append(part.text());
            // PDF text extraction may interleave the two columns.
            if (characters(expected.toString()).entrySet().stream().anyMatch(e -> actual.getOrDefault(e.getKey(),0)<e.getValue()))
                issues.add(new Issue(null,"文字","blocking","导出文字与原稿不符，请检查特殊字符、字体或排版。"));
        }
        return new Output(bytes,pages,measurements);
    }

    private static Map<Integer,Integer> characters(String text) {
        var counts=new HashMap<Integer,Integer>();
        Normalizer.normalize(text,Normalizer.Form.NFKC).codePoints().filter(c -> !Character.isWhitespace(c))
            .forEach(c -> counts.merge(c,1,Integer::sum));
        return counts;
    }
}
