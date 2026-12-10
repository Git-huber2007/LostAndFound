import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeLocale,
  buildLanguageInstruction,
  formatLocalizedNotification,
} from '../services/i18n.js';
import { fallbackGenerateQuestions } from '../services/gemini.js';

describe('Multilingual i18n & Prompt Handling', () => {
  it('normalizes Accept-Language headers and falls back cleanly to en', () => {
    assert.equal(normalizeLocale('kn-IN,kn;q=0.9,en;q=0.8'), 'kn');
    assert.equal(normalizeLocale('hi'), 'hi');
    assert.equal(normalizeLocale('te-IN'), 'te');
    assert.equal(normalizeLocale('fr-FR,de;q=0.8'), 'en');
    assert.equal(normalizeLocale(''), 'en');
    assert.equal(normalizeLocale(undefined), 'en');
  });

  it('builds explicit Gemini language instructions for non-English locales', () => {
    assert.equal(buildLanguageInstruction('en'), '');
    assert.match(buildLanguageInstruction('kn'), /Kannada/i);
    assert.match(buildLanguageInstruction('hi'), /Hindi/i);
    assert.match(buildLanguageInstruction('te'), /Telugu/i);
  });

  it('generates localized fallback ownership questions in en, kn, hi, and te', () => {
    const sampleFound = {
      id: 'itm_test_i18n',
      title: 'Black JBL Earbuds Case',
      category: 'earbuds',
      hiddenDetails: 'Red lightning sticker on lid; scuff near USB-C port; white right tip.',
      fingerprint: { distinctiveMarks: ['red sticker'], brand: 'JBL' },
    };

    const enQ = fallbackGenerateQuestions(sampleFound, 'en');
    const knQ = fallbackGenerateQuestions(sampleFound, 'kn');
    const hiQ = fallbackGenerateQuestions(sampleFound, 'hi');
    const teQ = fallbackGenerateQuestions(sampleFound, 'te');

    assert.equal(enQ.questions.length, 3);
    assert.equal(knQ.questions.length, 3);
    assert.equal(hiQ.questions.length, 3);
    assert.equal(teQ.questions.length, 3);

    // Confirm distinct localized scripts are returned
    assert.notEqual(knQ.questions[0], enQ.questions[0]);
    assert.notEqual(hiQ.questions[0], enQ.questions[0]);
    assert.notEqual(teQ.questions[0], enQ.questions[0]);
    assert.equal(knQ.locale, 'kn');
    assert.equal(hiQ.locale, 'hi');
    assert.equal(teQ.locale, 'te');
  });

  it('formats localized notifications with English fallback', () => {
    const kn = formatLocalizedNotification('CLAIM_VERIFIED', { title: 'Wallet' }, 'kn');
    const hi = formatLocalizedNotification('CLAIM_VERIFIED', { title: 'Wallet' }, 'hi');
    const te = formatLocalizedNotification('CLAIM_VERIFIED', { title: 'Wallet' }, 'te');
    const fb = formatLocalizedNotification('CLAIM_VERIFIED', { title: 'Wallet' }, 'fr');

    assert.ok(kn.includes('Wallet'));
    assert.ok(hi.includes('Wallet'));
    assert.ok(te.includes('Wallet'));
    assert.match(fb, /Ownership VERIFIED/);
  });
});
