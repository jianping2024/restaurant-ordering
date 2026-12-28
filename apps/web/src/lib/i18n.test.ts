import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveUiLanguageFromAcceptLanguage } from './i18n';

test('resolveUiLanguageFromAcceptLanguage falls back to pt when empty', () => {
  assert.equal(resolveUiLanguageFromAcceptLanguage(null), 'pt');
  assert.equal(resolveUiLanguageFromAcceptLanguage(''), 'pt');
  assert.equal(resolveUiLanguageFromAcceptLanguage('   '), 'pt');
});

test('resolveUiLanguageFromAcceptLanguage matches zh / en / pt subtags', () => {
  assert.equal(resolveUiLanguageFromAcceptLanguage('zh-CN,zh;q=0.9,en;q=0.8'), 'zh');
  assert.equal(resolveUiLanguageFromAcceptLanguage('zh-TW;q=0.9,en-US;q=0.8'), 'zh');
  assert.equal(resolveUiLanguageFromAcceptLanguage('en-GB,en;q=0.9,pt;q=0.8'), 'en');
  assert.equal(resolveUiLanguageFromAcceptLanguage('pt-PT,pt;q=0.9'), 'pt');
});

test('resolveUiLanguageFromAcceptLanguage respects q weights and skips q=0', () => {
  assert.equal(resolveUiLanguageFromAcceptLanguage('en;q=0.5, zh-CN;q=0.9'), 'zh');
  assert.equal(resolveUiLanguageFromAcceptLanguage('zh;q=0, en-US;q=0.7'), 'en');
  assert.equal(resolveUiLanguageFromAcceptLanguage('en;q=0, pt;q=0.4'), 'pt');
});

test('resolveUiLanguageFromAcceptLanguage skips hidden/unsupported languages and falls back to pt', () => {
  assert.equal(resolveUiLanguageFromAcceptLanguage('fr-FR,fr;q=0.9'), 'pt');
  assert.equal(resolveUiLanguageFromAcceptLanguage('es-ES,en;q=0.6'), 'en');
  assert.equal(resolveUiLanguageFromAcceptLanguage('de-DE,de;q=0.8'), 'pt');
});
