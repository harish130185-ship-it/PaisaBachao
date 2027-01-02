package `in`.paisabachao.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class NativeExportHelperTest {
    @get:Rule
    val tmp = TemporaryFolder()

    @Test
    fun sanitizeFileNameRemovesTraversalAndIllegalChars() {
        assertEquals(
            "report-2026-12-.pdf",
            NativeExportHelper.sanitizeFileName("report:2026*12?.pdf"),
        )
        val traversal = NativeExportHelper.sanitizeFileName("../../etc/passwd", ".csv")
        assertFalse(traversal.contains(".."))
        assertFalse(traversal.contains("/"))
        assertFalse(traversal.contains("\\"))
        assertTrue(traversal.endsWith(".csv"))
        assertEquals(
            "paisabachao-export.pdf",
            NativeExportHelper.sanitizeFileName("   ", ".pdf"),
        )
        assertEquals(
            "हिन्दी-गुजराती-report.xlsx",
            NativeExportHelper.sanitizeFileName("हिन्दी/गुजराती*report", ".xlsx"),
        )
    }

    @Test
    fun normalizeMimeTypeAllowsOnlyKnownSafeExportTypes() {
        assertEquals("application/pdf", NativeExportHelper.normalizeMimeType("application/pdf"))
        assertEquals("text/csv", NativeExportHelper.normalizeMimeType("text/csv; charset=utf-8"))
        assertEquals("application/octet-stream", NativeExportHelper.normalizeMimeType("text/html"))
        assertEquals("application/octet-stream", NativeExportHelper.normalizeMimeType("application/x-sh"))
    }

    @Test
    fun writeSafeExportFileConfinesWritesToExportsDirectory() {
        val dir = tmp.newFolder("exports")
        val f = NativeExportHelper.writeSafeExportFile(dir, "../sneaky/report.csv", "a,b\n1,2".toByteArray())
        assertTrue(f.canonicalPath.startsWith(dir.canonicalPath + java.io.File.separator))
        assertTrue(f.exists())
        assertEquals("a,b\n1,2", f.readText())
        assertFalse(NativeExportHelper.isValidPayloadSize(0))
        assertTrue(NativeExportHelper.isValidPayloadSize(10))
    }

    @Test
    fun stripInternalLedgerMarkersRemovesTechnicalMetadataOnly() {
        assertEquals(
            "Partial cash",
            NativeExportHelper.stripInternalLedgerMarkers("[udhar:repay_in] [rep:abc-123] Partial cash"),
        )
        assertEquals(
            "Udhar repayment Ramesh",
            NativeExportHelper.stripInternalLedgerMarkers("Udhar repayment Ramesh [udhar:123e4567-e89b-12d3-a456-426614174000] • mut:xyz-1"),
        )
        assertEquals(
            "Tea with friends",
            NativeExportHelper.stripInternalLedgerMarkers("Tea with friends (123e4567-e89b-12d3-a456-426614174000)"),
        )
        assertEquals(
            "=SUM(A1:A9)",
            NativeExportHelper.stripInternalLedgerMarkers("=SUM(A1:A9)"),
        )
    }
}
