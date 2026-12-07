import { onUnmounted, reactive, watch } from 'vue';

export const fontRegions = [
  { id: 'interface', label: '界面' },
  { id: 'prompt', label: '题面' },
  { id: 'answer', label: '作答' },
  { id: 'review', label: '批改' },
] as const;
export type FontRegion = typeof fontRegions[number]['id'];
export type FontLanguage = 'zh' | 'en';
export type FontPreferences = Record<FontRegion, Record<FontLanguage, string>>;

const storageKey = 'cet-font-preferences-v1';
export const maxFontNameLength = 100;

function normalizeFontName(value: unknown): string {
  return typeof value === 'string' && !/[\u0000-\u001f\u007f]/.test(value)
    ? value.trim().slice(0, maxFontNameLength)
    : '';
}

function defaults(): FontPreferences {
  return { interface: { zh: '', en: '' }, prompt: { zh: '', en: '' }, answer: { zh: '', en: '' }, review: { zh: '', en: '' } };
}

function initialPreferences(): FontPreferences {
  const fonts = defaults();
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}');
    for (const { id } of fontRegions) {
      for (const lang of ['zh', 'en'] as const) fonts[id][lang] = normalizeFontName(saved?.[id]?.[lang]);
    }
  } catch { /* Preferences are optional. */ }
  return fonts;
}

const quoteFont = (name: string) => `"${name.replace(/["\\]/g, '\\$&')}"`;
const defaultSans = '"Segoe UI", Arial, "Helvetica Neue", "Liberation Sans"';
const defaultSerif = 'Georgia, "Times New Roman", "Liberation Serif"';
const defaultChinese = '"Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC"';
const latinRange = 'U+0000-024F, U+1D00-1DBF, U+1E00-1EFF, U+2000-206F, U+2070-209F, U+20A0-214F, U+2C60-2C7F, U+A720-A7FF, U+AB30-AB6F';

function latinAlias(region: FontRegion): string {
  return `CET ${region} Latin`;
}

// An installed font may contain both Latin and Han glyphs. Restrict the English
// face to Latin so a different Chinese choice still works in mixed text inputs.
function latinFaces(region: FontRegion, name: string): FontFace[] {
  if (!name) return [];
  const compact = name.replaceAll(' ', '');
  const variants = [
    { weight: 400, style: 'normal', suffix: '', names: [name, `${name} Regular`, compact, `${compact}-Regular`] },
    { weight: 700, style: 'normal', suffix: 'Bold', names: [] },
    { weight: 400, style: 'italic', suffix: 'Italic', names: [] },
    { weight: 700, style: 'italic', suffix: 'Bold Italic', names: [] },
  ];
  return variants.map(({ weight, style, suffix, names }) => {
    const sources = names.length ? names : [
      `${name} ${suffix}`, `${name} ${suffix.replaceAll(' ', '')}`,
      `${compact}-${suffix.replaceAll(' ', '')}`, `${compact} ${suffix}`,
    ];
    return new FontFace(latinAlias(region), [...new Set(sources)].map((source) => `local(${quoteFont(source)})`).join(', '), {
      weight: String(weight), style, unicodeRange: latinRange,
    });
  });
}

function fontStack(region: FontRegion, choice: FontPreferences[FontRegion], reading = false): string {
  return [
    choice.en && quoteFont(latinAlias(region)),
    reading ? defaultSerif : defaultSans,
    choice.zh && quoteFont(choice.zh),
    defaultChinese,
    reading ? 'serif' : 'sans-serif',
  ].filter(Boolean).join(', ');
}

export function useFontPreferences() {
  const fonts = reactive(initialPreferences());
  const root = document.documentElement;
  const registered = new Map<FontRegion, { name: string; faces: FontFace[] }>();

  function setFont(region: FontRegion, lang: FontLanguage, value: string) {
    fonts[region][lang] = normalizeFontName(value);
  }

  function resetFonts() {
    Object.assign(fonts, defaults());
  }

  watch(fonts, () => {
    for (const { id } of fontRegions) {
      const previous = registered.get(id);
      const name = fonts[id].en;
      if (previous?.name !== name) {
        for (const face of previous?.faces ?? []) document.fonts.delete(face);
        const faces = latinFaces(id, name);
        for (const face of faces) document.fonts.add(face);
        registered.set(id, { name, faces });
      }
      root.style.setProperty(`--font-${id}`, fontStack(id, fonts[id]));
    }
    root.style.setProperty('--font-answer-reading', fontStack('answer', fonts.answer, true));
    try { localStorage.setItem(storageKey, JSON.stringify(fonts)); } catch { /* Preferences are optional. */ }
  }, { immediate: true });

  onUnmounted(() => {
    for (const { faces } of registered.values()) {
      for (const face of faces) document.fonts.delete(face);
    }
    for (const { id } of fontRegions) root.style.removeProperty(`--font-${id}`);
    root.style.removeProperty('--font-answer-reading');
  });

  return { fonts, setFont, resetFonts };
}
