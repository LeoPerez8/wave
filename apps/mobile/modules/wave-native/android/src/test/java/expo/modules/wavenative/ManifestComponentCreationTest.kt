package expo.modules.wavenative

import android.app.AppComponentFactory
import android.content.Intent
import android.content.pm.ProviderInfo
import java.io.File
import javax.xml.parsers.DocumentBuilderFactory
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.ErrorCollector
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.w3c.dom.Element

/**
 * Creates every service, receiver and provider the module's manifest declares, through the
 * factory Android uses. Wave closes when one of them throws there, and a provider or the playback
 * service does it as Wave opens.
 *
 * Android builds a Service before it attaches the service's context, so a field that asks the
 * context for anything throws (2.5.0, #2571). A provider gets its context and its onCreate as the
 * process starts, so those run here too. A service's onCreate and a receiver's onReceive come
 * after creation and don't run. RecognizeTileService isn't covered: plugins/shareShortcut.ts adds
 * it to the app's manifest at prebuild, not to this one.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class ManifestComponentCreationTest {
  /** Reports every component that can't be created, not only the first. */
  @get:Rule val errors = ErrorCollector()

  private val context = RuntimeEnvironment.getApplication()
  private val loader = javaClass.classLoader!!
  private val factory = AppComponentFactory()

  @Test
  fun `every service builds before Android gives it a context`() =
    createEach("service") { name, _ -> factory.instantiateService(loader, name, Intent()) }

  @Test
  fun `every receiver builds`() =
    createEach("receiver") { name, _ -> factory.instantiateReceiver(loader, name, Intent()) }

  @Test
  fun `every provider builds and starts with the app`() =
    createEach("provider") { name, declared ->
      val info = ProviderInfo().also {
        it.name = name
        it.packageName = context.packageName
        it.applicationInfo = context.applicationInfo
        it.authority = declared.android("authorities").replace("\${applicationId}", context.packageName)
        it.exported = declared.android("exported").toBoolean()
        it.grantUriPermissions = declared.android("grantUriPermissions").toBoolean()
      }
      factory.instantiateProvider(loader, name).attachInfo(context, info)
    }

  private fun createEach(kind: String, create: (name: String, declared: Element) -> Unit) {
    val components = declared(kind)
    assertTrue("The manifest declares no $kind", components.isNotEmpty())
    for (component in components) {
      val name = component.android("name").let { if (it.startsWith(".")) NAMESPACE + it else it }
      try {
        create(name, component)
      } catch (error: Throwable) {
        errors.addError(AssertionError("Android can't create the $kind $name: $error", error))
      }
    }
  }

  /** Read from the source: Robolectric is given no manifest. Gradle runs tests in the module's folder. */
  private fun declared(kind: String): List<Element> {
    val parser = DocumentBuilderFactory.newInstance().apply { isNamespaceAware = true }.newDocumentBuilder()
    val nodes = parser.parse(File("src/main/AndroidManifest.xml")).getElementsByTagName(kind)
    return List(nodes.length) { nodes.item(it) as Element }
  }

  private fun Element.android(attribute: String): String =
    getAttributeNS("http://schemas.android.com/apk/res/android", attribute)

  private companion object {
    /** What Android puts before a manifest name that starts with a dot. */
    val NAMESPACE: String = R::class.java.name.substringBeforeLast('.')
  }
}
