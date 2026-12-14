import { applyTheme, loadThemePref, resolveTheme, saveThemePref, THEME_KEY } from './theme';

describe('theme', () => {
  beforeEach(() => localStorage.clear());

  // риск: без сохранённого выбора тема должна следовать системе, а не застревать на светлой
  it('defaults to system and follows the OS', () => {
    expect(loadThemePref()).toBe('system');
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });

  // риск: явный выбор пользователя перекрывается системной темой
  it('explicit choice wins over the OS', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  // риск: выбор теряется после перезагрузки; «system» оставляет мусор в storage
  it('persists choice; system clears the key', () => {
    saveThemePref('dark');
    expect(loadThemePref()).toBe('dark');
    saveThemePref('system');
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
    expect(loadThemePref()).toBe('system');
  });

  // риск: испорченное значение в storage ломает тему
  it('ignores garbage in storage', () => {
    localStorage.setItem(THEME_KEY, 'neon');
    expect(loadThemePref()).toBe('system');
  });

  it('sets data-theme on the root element', () => {
    applyTheme('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    applyTheme('light');
    expect(document.documentElement.dataset.theme).toBe('light');
  });
});
