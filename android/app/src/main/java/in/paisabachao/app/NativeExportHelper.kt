package `in`.paisabachao.app

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import android.os.Build
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File

/**
 * Safe Android export helper for PDF generation, filename sanitization, and MIME validation.
 * Uses Android's public PdfDocument + StaticLayout API (HarfBuzz Unicode shaping for Hindi,
 * Gujarati, English, and ₹ with zero hidden constructors and zero storage permissions).
 */
object NativeExportHelper {
    private const val MAX_EXPORT_BYTES = 20 * 1024 * 1024 // 20 MB cap
    private const val MAX_FILE_NAME_LEN = 120

    val ALLOWED_MIME_TYPES: Set<String> = setOf(
        "application/pdf",
        "text/csv",
        "application/json",
        "application/octet-stream",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "text/plain",
    )

    fun sanitizeFileName(raw: String?, fallbackExt: String = ""): String {
        val baseInput = (raw ?: "").trim()
            .replace(Regex("[\\u0000-\\u001F\\u007F]"), "")
            .replace(Regex("[\\\\/:*?\"<>|]+"), "-")
            .replace(Regex("\\.{2,}"), ".")
            .trimStart('.')
            .trim()
        val trimmed = baseInput.take(MAX_FILE_NAME_LEN).ifBlank { "paisabachao-export" }
        return if (fallbackExt.isNotEmpty() && !trimmed.lowercase().endsWith(fallbackExt.lowercase())) {
            "$trimmed$fallbackExt"
        } else {
            trimmed
        }
    }

    fun normalizeMimeType(raw: String?): String {
        val base = (raw ?: "").substringBefore(';').trim().lowercase()
        return if (base in ALLOWED_MIME_TYPES) base else "application/octet-stream"
    }

    fun isValidPayloadSize(byteLength: Int): Boolean = byteLength in 1..MAX_EXPORT_BYTES

    fun writeSafeExportFile(exportsDir: File, requestedName: String, bytes: ByteArray): File {
        require(isValidPayloadSize(bytes.size)) { "Export file is empty or exceeds size limit." }
        if (!exportsDir.exists() && !exportsDir.mkdirs()) {
            throw IllegalStateException("Could not create temporary export folder.")
        }
        val safeName = sanitizeFileName(requestedName)
        val outFile = File(exportsDir, safeName)
        val rootCanonical = exportsDir.canonicalPath + File.separator
        if (!outFile.canonicalPath.startsWith(rootCanonical)) {
            throw SecurityException("Invalid export file path.")
        }
        outFile.writeBytes(bytes)
        return outFile
    }

    private fun buildLayout(
        text: String,
        paint: TextPaint,
        width: Int,
        align: Layout.Alignment = Layout.Alignment.ALIGN_NORMAL,
    ): StaticLayout {
        val safeWidth = width.coerceAtLeast(10)
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            StaticLayout.Builder.obtain(text, 0, text.length, paint, safeWidth)
                .setAlignment(align)
                .setLineSpacing(1.5f, 1.0f)
                .setIncludePad(false)
                .build()
        } else {
            @Suppress("DEPRECATION")
            StaticLayout(text, paint, safeWidth, align, 1.0f, 1.5f, false)
        }
    }

    /**
     * Generates a real multi-page A4 PDF (595x842pt) with selectable Unicode text supporting
     * Hindi (Devanagari), Gujarati, English, and ₹ via Android's native system fonts.
     */
    fun generateReportPdfBytes(reportJson: String): ByteArray {
        val root = JSONObject(reportJson)
        val brandName = root.optString("brandName", "PaisaBachao")
        val title = root.optString("title", "Financial Report")
        val dateRangeLabel = root.optString("dateRangeLabel", "")
        val startDate = root.optString("startDate", "")
        val endDate = root.optString("endDate", "")
        val generatedAt = root.optString("generatedAtLabel", "")
        val filterLabel = if (root.isNull("filterLabel")) "" else root.optString("filterLabel", "")
        val filteredMode = root.optBoolean("filteredMode", false)
        val summaryArr = root.optJSONArray("summary") ?: JSONArray()
        val categoriesArr = root.optJSONArray("categories") ?: JSONArray()
        val methodsArr = root.optJSONArray("paymentMethods") ?: JSONArray()
        val rowsArr = root.optJSONArray("rows") ?: JSONArray()

        val pageW = 595
        val pageH = 842
        val margin = 28f
        val contentW = pageW - margin * 2
        val footerY = pageH - 28f
        val maxY = footerY - 18f

        val doc = PdfDocument()
        var pageNum = 0
        var page: PdfDocument.Page? = null
        var canvas: Canvas? = null
        var y = margin

        val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG)
        val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }

        fun makeTextPaint(size: Float, color: Int, bold: Boolean = false): TextPaint =
            TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
                textSize = size
                this.color = color
                typeface = Typeface.create(Typeface.SANS_SERIF, if (bold) Typeface.BOLD else Typeface.NORMAL)
            }

        val brandPaint = makeTextPaint(10f, Color.parseColor("#087F5B"), true)
        val titlePaint = makeTextPaint(16f, Color.parseColor("#0F172A"), true)
        val metaPaint = makeTextPaint(8f, Color.parseColor("#475569"), false)
        val headingPaint = makeTextPaint(10f, Color.parseColor("#065F46"), true)
        val cellPaint = makeTextPaint(7.6f, Color.parseColor("#0F172A"), false)
        val cellBoldPaint = makeTextPaint(7.6f, Color.parseColor("#0F172A"), true)
        val headerPaint = makeTextPaint(7.5f, Color.parseColor("#065F46"), true)
        val footerPaint = makeTextPaint(7.2f, Color.parseColor("#64748B"), false)

        fun finishCurrentPage() {
            val p = page ?: return
            val c = canvas ?: return
            strokePaint.color = Color.parseColor("#CBD5E1")
            strokePaint.strokeWidth = 0.7f
            c.drawLine(margin, footerY - 8f, pageW - margin, footerY - 8f, strokePaint)
            c.drawText("$brandName — Reconciled Financial Report", margin, footerY + 2f, footerPaint)
            val pLabel = "Page $pageNum"
            c.drawText(pLabel, pageW - margin - footerPaint.measureText(pLabel), footerY + 2f, footerPaint)
            doc.finishPage(p)
            page = null
            canvas = null
        }

        fun newPage() {
            if (page != null) finishCurrentPage()
            pageNum += 1
            val info = PdfDocument.PageInfo.Builder(pageW, pageH, pageNum).create()
            page = doc.startPage(info)
            canvas = page!!.canvas
            canvas!!.drawColor(Color.WHITE)
            y = margin
        }

        fun ensureSpace(needed: Float) {
            if (y + needed > maxY) {
                newPage()
            }
        }

        fun drawTextBlock(text: String, paint: TextPaint, x: Float, width: Float, align: Layout.Alignment = Layout.Alignment.ALIGN_NORMAL): Float {
            val layout = buildLayout(text, paint, width.toInt(), align)
            canvas!!.save()
            canvas!!.translate(x, y)
            layout.draw(canvas!!)
            canvas!!.restore()
            return layout.height.toFloat()
        }

        fun drawSectionTitle(label: String) {
            ensureSpace(34f)
            fillPaint.color = Color.parseColor("#087F5B")
            canvas!!.drawRect(margin, y + 1f, margin + 3f, y + 13f, fillPaint)
            canvas!!.drawText(label, margin + 8f, y + 10.5f, headingPaint)
            y += 18f
        }

        fun drawTable(
            headers: List<String>,
            ratios: List<Float>,
            aligns: List<Layout.Alignment>,
            rows: List<List<String>>,
        ) {
            val widths = ratios.map { contentW * it }
            fun drawHeaderRow() {
                fillPaint.color = Color.parseColor("#E8F8F0")
                canvas!!.drawRect(margin, y, pageW - margin, y + 16f, fillPaint)
                strokePaint.color = Color.parseColor("#087F5B")
                strokePaint.strokeWidth = 0.8f
                canvas!!.drawLine(margin, y, pageW - margin, y, strokePaint)
                canvas!!.drawLine(margin, y + 16f, pageW - margin, y + 16f, strokePaint)
                var cx = margin
                headers.forEachIndexed { idx, h ->
                    val w = widths[idx]
                    val layout = buildLayout(h, headerPaint, (w - 6f).toInt(), aligns[idx])
                    canvas!!.save()
                    canvas!!.translate(cx + 3f, y + 4f)
                    layout.draw(canvas!!)
                    canvas!!.restore()
                    cx += w
                }
                y += 16f
            }

            ensureSpace(38f)
            drawHeaderRow()

            rows.forEachIndexed { rIdx, row ->
                val layouts = row.mapIndexed { idx, cellText ->
                    val paint = if (idx == 1) cellBoldPaint else cellPaint
                    buildLayout(cellText, paint, (widths[idx] - 6f).toInt(), aligns[idx])
                }
                val maxH = (layouts.maxOfOrNull { it.height } ?: 10).toFloat()
                val rowH = (maxH + 6f).coerceAtLeast(15f)
                if (y + rowH > maxY) {
                    newPage()
                    drawHeaderRow()
                }
                if (rIdx % 2 == 1) {
                    fillPaint.color = Color.parseColor("#F8FAFC")
                    canvas!!.drawRect(margin, y, pageW - margin, y + rowH, fillPaint)
                }
                var cx = margin
                layouts.forEachIndexed { idx, layout ->
                    canvas!!.save()
                    canvas!!.translate(cx + 3f, y + 3f)
                    layout.draw(canvas!!)
                    canvas!!.restore()
                    cx += widths[idx]
                }
                strokePaint.color = Color.parseColor("#E2E8F0")
                strokePaint.strokeWidth = 0.5f
                canvas!!.drawLine(margin, y + rowH, pageW - margin, y + rowH, strokePaint)
                y += rowH
            }
            y += 10f
        }

        // Page 1 Header
        newPage()
        canvas!!.drawText(brandName.uppercase(), margin, y + 9f, brandPaint)
        if (dateRangeLabel.isNotEmpty()) {
            val dr = "Period: $dateRangeLabel"
            canvas!!.drawText(dr, pageW - margin - metaPaint.measureText(dr), y + 9f, metaPaint)
        }
        y += 14f
        canvas!!.drawText(title, margin, y + 14f, titlePaint)
        val rangeLine = "$startDate to $endDate"
        canvas!!.drawText(rangeLine, pageW - margin - metaPaint.measureText(rangeLine), y + 8f, metaPaint)
        if (generatedAt.isNotEmpty()) {
            val gen = "Generated: $generatedAt"
            canvas!!.drawText(gen, pageW - margin - metaPaint.measureText(gen), y + 18f, metaPaint)
        }
        y += 24f
        strokePaint.color = Color.parseColor("#087F5B")
        strokePaint.strokeWidth = 1.6f
        canvas!!.drawLine(margin, y, pageW - margin, y, strokePaint)
        y += 8f

        if (filteredMode && filterLabel.isNotEmpty()) {
            val bannerText = "Filtered Export: $filterLabel — Unrelated categories and income excluded."
            val bl = buildLayout(bannerText, makeTextPaint(7.6f, Color.parseColor("#78350F"), true), (contentW - 12f).toInt())
            val bh = bl.height + 8f
            fillPaint.color = Color.parseColor("#FEF3C7")
            canvas!!.drawRect(margin, y, pageW - margin, y + bh, fillPaint)
            strokePaint.color = Color.parseColor("#F59E0B")
            strokePaint.strokeWidth = 0.7f
            canvas!!.drawRect(margin, y, pageW - margin, y + bh, strokePaint)
            canvas!!.save()
            canvas!!.translate(margin + 6f, y + 4f)
            bl.draw(canvas!!)
            canvas!!.restore()
            y += bh + 8f
        }

        // Summary KPI strip
        if (summaryArr.length() > 0) {
            val count = summaryArr.length()
            val gap = 4f
            val boxW = (contentW - gap * (count - 1)) / count
            val boxH = 34f
            for (i in 0 until count) {
                val pair = summaryArr.optJSONArray(i) ?: continue
                val label = pair.optString(0, "")
                val value = pair.optString(1, "")
                val bx = margin + i * (boxW + gap)
                fillPaint.color = Color.parseColor("#F8FAFC")
                val rect = RectF(bx, y, bx + boxW, y + boxH)
                canvas!!.drawRoundRect(rect, 4f, 4f, fillPaint)
                strokePaint.color = Color.parseColor("#CBD5E1")
                strokePaint.strokeWidth = 0.6f
                canvas!!.drawRoundRect(rect, 4f, 4f, strokePaint)
                val lblLayout = buildLayout(label, makeTextPaint(6.2f, Color.parseColor("#475569"), true), (boxW - 8f).toInt())
                val valLayout = buildLayout(value, makeTextPaint(8.8f, Color.parseColor("#0F172A"), true), (boxW - 8f).toInt())
                canvas!!.save()
                canvas!!.translate(bx + 4f, y + 5f)
                lblLayout.draw(canvas!!)
                canvas!!.restore()
                canvas!!.save()
                canvas!!.translate(bx + 4f, y + 16f)
                valLayout.draw(canvas!!)
                canvas!!.restore()
            }
            y += boxH + 12f
        }

        // Categories
        if (categoriesArr.length() > 0) {
            drawSectionTitle("Category Breakdown")
            val catRows = mutableListOf<List<String>>()
            for (i in 0 until categoriesArr.length()) {
                val obj = categoriesArr.optJSONObject(i) ?: continue
                catRows.add(
                    listOf(
                        obj.optString("category", ""),
                        obj.optString("gross", ""),
                        obj.optString("refund", ""),
                        obj.optString("net", ""),
                        obj.optString("share", ""),
                    ),
                )
            }
            drawTable(
                listOf("Category", "Gross", "Refunds", "Net (Signed)", "Share"),
                listOf(0.36f, 0.18f, 0.18f, 0.18f, 0.10f),
                listOf(
                    Layout.Alignment.ALIGN_NORMAL,
                    Layout.Alignment.ALIGN_OPPOSITE,
                    Layout.Alignment.ALIGN_OPPOSITE,
                    Layout.Alignment.ALIGN_OPPOSITE,
                    Layout.Alignment.ALIGN_OPPOSITE,
                ),
                catRows,
            )
        }

        // Payment Methods
        if (methodsArr.length() > 0) {
            drawSectionTitle("Payment Method Breakdown")
            val pmRows = mutableListOf<List<String>>()
            for (i in 0 until methodsArr.length()) {
                val obj = methodsArr.optJSONObject(i) ?: continue
                pmRows.add(
                    listOf(
                        obj.optString("method", ""),
                        obj.optString("gross", ""),
                        obj.optString("refund", ""),
                        obj.optString("net", ""),
                    ),
                )
            }
            drawTable(
                listOf("Method", "Gross", "Refunds", "Net (Signed)"),
                listOf(0.40f, 0.20f, 0.20f, 0.20f),
                listOf(
                    Layout.Alignment.ALIGN_NORMAL,
                    Layout.Alignment.ALIGN_OPPOSITE,
                    Layout.Alignment.ALIGN_OPPOSITE,
                    Layout.Alignment.ALIGN_OPPOSITE,
                ),
                pmRows,
            )
        }

        // Transactions
        drawSectionTitle("Transactions (${rowsArr.length()})")
        if (rowsArr.length() == 0) {
            y += drawTextBlock("No matching transactions for the selected date range and filters.", metaPaint, margin, contentW)
        } else {
            val txRows = mutableListOf<List<String>>()
            for (i in 0 until rowsArr.length()) {
                val obj = rowsArr.optJSONObject(i) ?: continue
                txRows.add(
                    listOf(
                        obj.optString("date", ""),
                        obj.optString("description", ""),
                        obj.optString("category", ""),
                        obj.optString("type", ""),
                        obj.optString("method", ""),
                        obj.optString("amount", ""),
                        obj.optString("status", ""),
                    ),
                )
            }
            drawTable(
                listOf("Date", "Description", "Category", "Type", "Method", "Signed Amt", "Status"),
                listOf(0.12f, 0.30f, 0.13f, 0.11f, 0.08f, 0.13f, 0.13f),
                listOf(
                    Layout.Alignment.ALIGN_NORMAL,
                    Layout.Alignment.ALIGN_NORMAL,
                    Layout.Alignment.ALIGN_NORMAL,
                    Layout.Alignment.ALIGN_NORMAL,
                    Layout.Alignment.ALIGN_NORMAL,
                    Layout.Alignment.ALIGN_OPPOSITE,
                    Layout.Alignment.ALIGN_NORMAL,
                ),
                txRows,
            )
        }

        finishCurrentPage()
        val out = ByteArrayOutputStream()
        try {
            doc.writeTo(out)
        } finally {
            doc.close()
        }
        return out.toByteArray()
    }
}
