package expo.modules.fujintranslate

import com.google.mlkit.common.model.DownloadConditions
import com.google.mlkit.common.model.RemoteModelManager
import com.google.mlkit.nl.languageid.LanguageIdentification
import com.google.mlkit.nl.translate.TranslateLanguage
import com.google.mlkit.nl.translate.TranslateRemoteModel
import com.google.mlkit.nl.translate.Translation
import com.google.mlkit.nl.translate.Translator
import com.google.mlkit.nl.translate.TranslatorOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * On-device translation with Google ML Kit: the text never leaves the phone.
 * ML Kit does report usage data to Google (device, app, languages, errors).
 * Each language needs a model (~30 MB), downloaded on first use and kept.
 */
class FujinTranslateModule : Module() {
  /** One translator per language pair, kept while the app runs (creating one loads the models). */
  private val translators = mutableMapOf<String, Translator>()

  /** "zh-Latn" or "pt-BR" → the ML Kit language, or null when ML Kit cannot translate it. */
  private fun language(tag: String): String? = TranslateLanguage.fromLanguageTag(tag.substringBefore('-').lowercase())

  private fun translator(source: String, target: String): Translator =
    translators.getOrPut("$source>$target") {
      Translation.getClient(TranslatorOptions.Builder().setSourceLanguage(source).setTargetLanguage(target).build())
    }

  override fun definition() = ModuleDefinition {
    Name("FujinTranslate")

    Function("supports") { code: String -> language(code) != null }

    AsyncFunction("translate") { texts: List<String>, source: String, target: String, promise: Promise ->
      val to = language(target) ?: return@AsyncFunction promise.reject("ERR_LANGUAGE", "Cannot translate into $target on this device", null)
      // The source: given, or detected from the texts (at most 2000 characters are enough).
      val withSource = { tag: String ->
        val from = language(tag)
        when {
          from == null -> promise.reject("ERR_LANGUAGE", "Cannot translate from $tag on this device", null)
          from == to -> promise.resolve(mapOf("texts" to texts, "detected" to from))
          else -> run(texts, from, to, promise)
        }
      }
      if (source != "auto") {
        withSource(source)
      } else {
        LanguageIdentification.getClient()
          .identifyLanguage(texts.joinToString("\n").take(2000))
          .addOnSuccessListener { tag ->
            if (tag == "und") promise.reject("ERR_LANGUAGE", "Language not recognised", null) else withSource(tag)
          }
          .addOnFailureListener { e -> promise.reject("ERR_DETECT", e.message ?: "Language detection failed", e) }
      }
    }

    AsyncFunction("downloadedLanguages") { promise: Promise ->
      RemoteModelManager.getInstance()
        .getDownloadedModels(TranslateRemoteModel::class.java)
        .addOnSuccessListener { models -> promise.resolve(models.map { it.language }) }
        .addOnFailureListener { e -> promise.reject("ERR_MODELS", e.message ?: "Could not list models", e) }
    }

    AsyncFunction("deleteLanguage") { code: String, promise: Promise ->
      val lang = language(code) ?: return@AsyncFunction promise.resolve(null)
      RemoteModelManager.getInstance()
        .deleteDownloadedModel(TranslateRemoteModel.Builder(lang).build())
        .addOnSuccessListener { promise.resolve(null) }
        .addOnFailureListener { e -> promise.reject("ERR_MODELS", e.message ?: "Could not delete the model", e) }
    }

    OnDestroy {
      translators.values.forEach { it.close() }
      translators.clear()
    }
  }

  /** Downloads the models if needed, then translates the texts one after the other. */
  private fun run(texts: List<String>, from: String, to: String, promise: Promise) {
    val client = translator(from, to)
    client.downloadModelIfNeeded(DownloadConditions.Builder().build())
      .addOnSuccessListener {
        val out = ArrayList<String>(texts.size)
        fun next(i: Int) {
          if (i == texts.size) {
            promise.resolve(mapOf("texts" to out, "detected" to from))
            return
          }
          client.translate(texts[i])
            .addOnSuccessListener { result ->
              out.add(result)
              next(i + 1)
            }
            .addOnFailureListener { e -> promise.reject("ERR_TRANSLATE", e.message ?: "Translation failed", e) }
        }
        next(0)
      }
      .addOnFailureListener { e -> promise.reject("ERR_DOWNLOAD", e.message ?: "Could not download the language model", e) }
  }
}
