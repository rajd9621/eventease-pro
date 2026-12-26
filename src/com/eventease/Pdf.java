package com.eventease;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * A tiny, dependency-free PDF writer.
 *
 * Produces a valid multi-page PDF (A4, Helvetica) from simple text commands.
 * Only used to render the event booking summary.
 */
public class Pdf {

    private static final double PAGE_W = 595;
    private static final double PAGE_H = 842;
    private static final double MARGIN = 48;
    private static final double BOTTOM = 60;

    private final List<StringBuilder> pages = new ArrayList<>();
    private final List<List<Img>> pageImgs = new ArrayList<>();
    private StringBuilder cur;
    private List<Img> curImgs;
    private double y;
    private int imgSeq = 0;

    private String accent = "0.48 0.23 0.93"; // purple RGB

    /** One embedded JPEG image placed on a page. */
    private static final class Img {
        final String name;
        final byte[] data;
        final int w, h;
        Img(String name, byte[] data, int w, int h) { this.name = name; this.data = data; this.w = w; this.h = h; }
    }

    public Pdf() { newPage(); }

    private void newPage() {
        cur = new StringBuilder();
        pages.add(cur);
        curImgs = new ArrayList<>();
        pageImgs.add(curImgs);
        y = PAGE_H - MARGIN;
    }

    private void ensure(double need) {
        if (y - need < BOTTOM) newPage();
    }

    /* ------------------------------ public API ------------------------------ */

    public Pdf title(String text) {
        ensure(34);
        text(text, MARGIN, y, 20, true, "0.10 0.08 0.18");
        y -= 26;
        return this;
    }

    public Pdf subtitle(String text) {
        ensure(20);
        text(text, MARGIN, y, 10.5, false, "0.42 0.40 0.50");
        y -= 18;
        return this;
    }

    public Pdf heading(String text) {
        ensure(30);
        y -= 8;
        text(text, MARGIN, y, 13, true, accent);
        y -= 8;
        rule(0.85);
        y -= 12;
        return this;
    }

    /**
     * Label on the left, value on the right column.
     * If the label is too long to share a line, the value drops to its own line
     * so the two never overlap.
     */
    public Pdf kv(String label, String value) {
        List<String> labelLines = wrap(label == null ? "" : label, 10.5, 170);
        List<String> valueLines = wrap(value == null ? "" : value, 11, 300);

        if (labelLines.size() == 1) {
            ensure(20);
            text(labelLines.get(0), MARGIN, y, 10.5, false, "0.42 0.40 0.50");
            for (int i = 0; i < valueLines.size(); i++) {
                if (i > 0) { y -= 15; ensure(20); }
                text(valueLines.get(i), 235, y, 11, true, "0.10 0.08 0.18");
            }
            y -= 17;
        } else {
            for (String ll : labelLines) {
                ensure(18);
                text(ll, MARGIN, y, 10.5, false, "0.42 0.40 0.50");
                y -= 15;
            }
            for (String vl : valueLines) {
                ensure(18);
                text(vl, MARGIN + 14, y, 11, true, "0.10 0.08 0.18");
                y -= 15;
            }
            y -= 4;
        }
        return this;
    }

    public Pdf para(String text) {
        for (String line : wrap(text, 10.5, PAGE_W - 2 * MARGIN)) {
            ensure(18);
            text(line, MARGIN, y, 10.5, false, "0.20 0.18 0.30");
            y -= 16;
        }
        return this;
    }

    public Pdf bullet(String text) {
        List<String> lines = wrap(text, 10.5, PAGE_W - 2 * MARGIN - 14);
        for (int i = 0; i < lines.size(); i++) {
            ensure(18);
            if (i == 0) text("\u2022", MARGIN + 2, y, 10.5, false, accent);
            text(lines.get(i), MARGIN + 16, y, 10.5, false, "0.20 0.18 0.30");
            y -= 16;
        }
        return this;
    }

    public Pdf note(String text) {
        for (String line : wrap(text, 9.5, PAGE_W - 2 * MARGIN)) {
            ensure(16);
            text(line, MARGIN, y, 9.5, false, "0.50 0.48 0.58");
            y -= 14;
        }
        return this;
    }

    public Pdf spacer(double h) { ensure(h); y -= h; return this; }

    public Pdf rule(double gray) {
        ensure(10);
        cur.append(String.format("%.3f %.3f %.3f RG 0.7 w %.1f %.1f m %.1f %.1f l S\n",
                gray, gray, gray, MARGIN, y, PAGE_W - MARGIN, y));
        return this;
    }

    public Pdf footer(String text) {
        ensure(16);
        text(text, MARGIN, 40, 8.5, false, "0.60 0.58 0.66");
        return this;
    }

    /**
     * Places a JPEG image in the flow, scaled to fit maxW x maxH and centred
     * inside that box. Non-JPEG data is ignored silently so the PDF still builds.
     */
    public Pdf image(byte[] jpeg, double maxW, double maxH) {
        if (jpeg == null || jpeg.length < 4) return this;
        if ((jpeg[0] & 0xFF) != 0xFF || (jpeg[1] & 0xFF) != 0xD8) return this; // not a JPEG
        int[] dim = jpegSize(jpeg);
        if (dim == null || dim[0] <= 0 || dim[1] <= 0) return this;

        double scale = Math.min(maxW / dim[0], maxH / dim[1]);
        double w = dim[0] * scale, h = dim[1] * scale;

        if (y - h < BOTTOM) newPage();
        double x = MARGIN + (maxW - w) / 2.0;
        double bottom = y - h;

        String name = "Im" + (++imgSeq);
        curImgs.add(new Img(name, jpeg, dim[0], dim[1]));
        cur.append("q ").append(fmt(w)).append(" 0 0 ").append(fmt(h)).append(" ")
           .append(fmt(x)).append(" ").append(fmt(bottom)).append(" cm /").append(name).append(" Do Q\n");
        y -= (h + 10);
        return this;
    }

    /** Reads width/height from a JPEG's SOF marker. Returns null if not found. */
    private static int[] jpegSize(byte[] d) {
        int i = 2;
        while (i + 9 < d.length) {
            if ((d[i] & 0xFF) != 0xFF) { i++; continue; }
            int marker = d[i + 1] & 0xFF;
            if (marker == 0xD8 || marker == 0x01 || (marker >= 0xD0 && marker <= 0xD7)) { i += 2; continue; }
            int len = ((d[i + 2] & 0xFF) << 8) | (d[i + 3] & 0xFF);
            boolean isSOF = marker >= 0xC0 && marker <= 0xCF
                    && marker != 0xC4 && marker != 0xC8 && marker != 0xCC;
            if (isSOF) {
                int h = ((d[i + 5] & 0xFF) << 8) | (d[i + 6] & 0xFF);
                int w = ((d[i + 7] & 0xFF) << 8) | (d[i + 8] & 0xFF);
                return new int[]{w, h};
            }
            i += 2 + len;
        }
        return null;
    }

    /* ------------------------------ drawing ------------------------------ */

    private void text(String s, double x, double yy, double size, boolean bold, String rgb) {
        cur.append("BT\n");
        cur.append(rgb).append(" rg\n");
        cur.append("/").append(bold ? "F2" : "F1").append(" ").append(fmt(size)).append(" Tf\n");
        cur.append(fmt(x)).append(" ").append(fmt(yy)).append(" Td\n");
        cur.append("(").append(escape(s)).append(") Tj\n");
        cur.append("ET\n");
    }

    /* ------------------------------ helpers ------------------------------ */

    /** Wrap text to a max width using an approximate Helvetica char width. */
    private static List<String> wrap(String text, double size, double maxWidth) {
        List<String> out = new ArrayList<>();
        if (text == null) text = "";
        double charW = size * 0.50;
        int maxChars = Math.max(10, (int) (maxWidth / charW));
        String[] words = text.split(" ");
        StringBuilder line = new StringBuilder();
        for (String w : words) {
            if (line.length() > 0 && line.length() + 1 + w.length() > maxChars) {
                out.add(line.toString());
                line.setLength(0);
            }
            if (line.length() > 0) line.append(' ');
            line.append(w);
        }
        if (line.length() > 0) out.add(line.toString());
        if (out.isEmpty()) out.add("");
        return out;
    }

    /** Make the string safe for a standard PDF content stream (Latin-1 only). */
    private static String escape(String s) {
        if (s == null) return "";
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '\u20b9') { b.append("Rs."); continue; }   // rupee
            if (c == '\u2013' || c == '\u2014') { b.append('-'); continue; }
            if (c == '\u2022') { b.append('-'); continue; }
            if (c == '\u00b7') { b.append('-'); continue; }
            if (c == '\\' || c == '(' || c == ')') { b.append('\\').append(c); continue; }
            if (c < 32 || c > 255) { b.append('?'); continue; }
            b.append(c);
        }
        return b.toString();
    }

    private static String fmt(double d) {
        if (d == Math.rint(d)) return String.valueOf((long) d);
        return String.format("%.2f", d);
    }

    /* ------------------------------ build ------------------------------ */

    /** An object whose body mixes a header string, raw binary and a trailer. */
    private static final class Raw {
        final String head; final byte[] data; final String tail;
        Raw(String head, byte[] data, String tail) { this.head = head; this.data = data; this.tail = tail; }
    }

    public byte[] build() {
        List<Object> objs = new ArrayList<>(); // 0-based, object number = index+1
        objs.add("<< /Type /Catalog /Pages 2 0 R >>");                                   // 1
        objs.add("");                                                                     // 2 (pages, filled later)
        objs.add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");               // 3
        objs.add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>");          // 4

        List<Integer> pageNums = new ArrayList<>();
        for (int pi = 0; pi < pages.size(); pi++) {
            StringBuilder content = pages.get(pi);
            List<Img> imgs = pageImgs.get(pi);

            // image XObjects for this page
            StringBuilder xobj = new StringBuilder();
            for (Img im : imgs) {
                int num = objs.size() + 1;
                xobj.append("/").append(im.name).append(" ").append(num).append(" 0 R ");
                String head = "<< /Type /XObject /Subtype /Image /Width " + im.w + " /Height " + im.h
                        + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "
                        + im.data.length + " >>\nstream\n";
                objs.add(new Raw(head, im.data, "\nendstream"));
            }

            byte[] cbytes = content.toString().getBytes(StandardCharsets.ISO_8859_1);
            int contNum = objs.size() + 1;
            objs.add("<< /Length " + cbytes.length + " >>\nstream\n" + content + "\nendstream");

            int pageNum = objs.size() + 1;
            String res = "<< /Font << /F1 3 0 R /F2 4 0 R >>";
            if (xobj.length() > 0) res += " /XObject << " + xobj.toString().trim() + " >>";
            res += " >>";
            objs.add("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources " + res
                    + " /Contents " + contNum + " 0 R >>");
            pageNums.add(pageNum);
        }

        StringBuilder kids = new StringBuilder();
        for (int pn : pageNums) kids.append(pn).append(" 0 R ");
        objs.set(1, "<< /Type /Pages /Kids [ " + kids.toString().trim() + " ] /Count " + pageNums.size() + " >>");

        // assemble
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        List<Integer> offsets = new ArrayList<>();
        write(out, "%PDF-1.4\n");
        for (int i = 0; i < objs.size(); i++) {
            offsets.add(out.size());
            write(out, (i + 1) + " 0 obj\n");
            Object o = objs.get(i);
            if (o instanceof Raw) {
                Raw r = (Raw) o;
                write(out, r.head);
                out.write(r.data, 0, r.data.length);
                write(out, r.tail);
            } else {
                write(out, String.valueOf(o));
            }
            write(out, "\nendobj\n");
        }
        int xrefStart = out.size();
        write(out, "xref\n0 " + (objs.size() + 1) + "\n");
        write(out, "0000000000 65535 f \n");
        for (int off : offsets) write(out, String.format("%010d 00000 n \n", off));
        write(out, "trailer\n<< /Size " + (objs.size() + 1) + " /Root 1 0 R >>\n");
        write(out, "startxref\n" + xrefStart + "\n%%EOF");

        return out.toByteArray();
    }

    private static void write(ByteArrayOutputStream out, String s) {
        byte[] b = s.getBytes(StandardCharsets.ISO_8859_1);
        out.write(b, 0, b.length);
    }
}
