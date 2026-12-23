package com.openmib.idea;

import com.intellij.openapi.project.Project;
import com.intellij.openapi.wm.ToolWindow;
import com.intellij.openapi.wm.ToolWindowFactory;
import com.intellij.ui.content.Content;
import com.intellij.ui.content.ContentFactory;
import com.intellij.ui.jcef.JBCefBrowser;
import org.jetbrains.annotations.NotNull;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;

/**
 * Opens the bundled offline openMibBrowser companion (SNMP Guide, quiz, themes and tools)
 * inside a JCEF-backed IntelliJ tool window.
 */
public final class SnmpGuideToolWindowFactory implements ToolWindowFactory {

    private static final String[] WEB_FILES = {
            "app.html",
            "app.css",
            "core.js",
            "theme.js",
            "guide.js",
            "quiz.js",
            "tools.js",
            "main.js",
            "data/knowledge-data.js",
            "data/quiz-data.js",
            "data/themes-data.js"
    };

    @Override
    public void createToolWindowContent(@NotNull Project project, @NotNull ToolWindow toolWindow) {
        JBCefBrowser browser;
        try {
            Path webRoot = Files.createTempDirectory("openmibrowser-snmp-guide-");
            for (String relative : WEB_FILES) {
                copyResource("/web/" + relative, webRoot.resolve(relative));
            }
            browser = new JBCefBrowser(webRoot.resolve("app.html").toUri().toString());
        } catch (Exception ex) {
            browser = new JBCefBrowser();
            browser.loadHTML(
                    "<html><body style=\"font-family:sans-serif;padding:24px\">" +
                            "<h2>openMibBrowser SNMP Guide</h2>" +
                            "<p>Failed to load bundled resources: " + escapeHtml(String.valueOf(ex.getMessage())) + "</p>" +
                            "</body></html>"
            );
        }
        Content content = ContentFactory.getInstance().createContent(browser.getComponent(), "SNMP Guide", false);
        content.setDisposer(browser);
        toolWindow.getContentManager().addContent(content);
    }

    private static void copyResource(String resource, Path target) throws IOException {
        Files.createDirectories(target.getParent());
        try (InputStream in = SnmpGuideToolWindowFactory.class.getResourceAsStream(resource)) {
            if (in == null) {
                throw new IOException("Missing bundled resource: " + resource);
            }
            Files.copy(in, target, StandardCopyOption.REPLACE_EXISTING);
        }
    }

    private static String escapeHtml(String value) {
        return value.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
    }
}
