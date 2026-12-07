# ML Kit finds its parts (language detection, translation) at run time through
# component registrars. When R8 renames or strips them, LanguageIdentification
# fails with a NullPointerException inside LanguageIdentifierImpl$Factory
# (seen 2026-11-30 in the release build). Keep ML Kit as it is.
-keep class com.google.mlkit.** { *; }
-keep class com.google.android.gms.internal.mlkit_language_id** { *; }
-keep class com.google.android.gms.internal.mlkit_translate** { *; }
-keep class com.google.android.gms.internal.mlkit_common** { *; }
