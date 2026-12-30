import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseVoiceUtterance } from '@/lib/voiceParser';
import {
  analyzeVoiceSaveCommand,
  analyzeVoiceSaveCommandWithAlternatives,
  evaluateDirectSaveEligibility,
} from '@/lib/voiceSaveCommand';

const REF_TODAY = '2026-12-29';

function evalUtterance(
  rawText: string,
  alternatives?: string[],
  voiceSaveOnCommand = true,
  quickVoiceSave = false,
) {
  const command = analyzeVoiceSaveCommandWithAlternatives(rawText, alternatives);
  const parseResult = parseVoiceUtterance({
    transcript: command.cleanedText || rawText,
    referenceToday: REF_TODAY,
    idPrefix: 'ac-test',
  });
  const decision = evaluateDirectSaveEligibility({
    command,
    parseResult,
    rawText,
    voiceSaveOnCommand,
    quickVoiceSave,
    isInterim: false,
  });
  return { command, parseResult, decision };
}

describe('Voice smart on-device auto-correct', () => {
  it('auto-corrects misheard "sev" / "safe" / "sabe" / "seve" / "entri" to save commands without leaking into description', () => {
    for (const [utterance, expectedHeard, expectedDesc] of [
      ['500 petrol sev', 'sev', 'Petrol'],
      ['62 nashta kiya, sev', 'sev', 'Nashta'],
      ['62 nashta rupaye sev', 'sev', 'Nashta'],
      ['doodh 60 safe karo', 'safe karo', 'Doodh'],
      ['petrol 300 sabe', 'sabe', 'Petrol'],
      ['chai 20 seve', 'seve', 'Chai'],
      ['auto 40 entri karo', 'entri karo', 'Auto'],
      ['sev karo 500 petrol', 'sev karo', 'Petrol'],
    ] as const) {
      const { command, parseResult, decision } = evalUtterance(utterance);
      expect(command.intent, utterance).toBe('save');
      expect(command.autoCorrection?.heard, utterance).toBe(expectedHeard);
      expect(command.autoCorrection?.confidence, utterance).toBe('high');
      expect(decision, utterance).toEqual({ action: 'direct_save', reason: 'voice_command' });
      expect(parseResult.status, utterance).toBe('ok');
      if (parseResult.status === 'ok') {
        expect(parseResult.drafts[0]?.description, utterance).toBe(expectedDesc);
      }
    }
  });

  it('auto-corrects Hindi Devanagari and Gujarati misheard save commands', () => {
    const hi1 = evalUtterance('500 पेट्रोल सेब करो');
    expect(hi1.command.intent).toBe('save');
    expect(hi1.command.autoCorrection?.heard).toBe('सेब करो');
    expect(hi1.command.autoCorrection?.correctedTo).toBe('सेव करो');
    expect(hi1.decision).toEqual({ action: 'direct_save', reason: 'voice_command' });

    const hi2 = evalUtterance('500 पेट्रोल सेब');
    expect(hi2.command.intent).toBe('save');
    expect(hi2.command.autoCorrection?.heard).toBe('सेब');
    expect(hi2.decision).toEqual({ action: 'direct_save', reason: 'voice_command' });

    const gu1 = evalUtterance('ચા 20 શેવ કરો');
    expect(gu1.command.intent).toBe('save');
    expect(gu1.command.autoCorrection?.heard).toBe('શેવ કરો');
    expect(gu1.command.autoCorrection?.correctedTo).toBe('સેવ કરો');
    expect(gu1.decision).toEqual({ action: 'direct_save', reason: 'voice_command' });
  });

  it('treats standalone misheard "sev" / "seve" / "safe" / "सेब" as standalone save commands for active drafts', () => {
    for (const word of ['sev', 'seve', 'safe', 'sev karo', 'सेब', 'શેવ', 'entri']) {
      const analysis = analyzeVoiceSaveCommand(word);
      expect(analysis.intent, word).toBe('save');
      expect(analysis.isStandaloneCommand, word).toBe(true);
      expect(analysis.cleanedText, word).toBe('');
      expect(analysis.autoCorrection, word).toBeDefined();
    }
  });

  it('protects real food items like "sev 50", "500 sev", "sev tamatar 60", "60 tamatar aur sev", and "1 kg seb 120"', () => {
    for (const food of [
      'sev 50',
      '500 sev',
      'sev tamatar 60',
      'sev murmura 40',
      '60 tamatar aur sev',
      '1 kg seb 120',
      '100 gram sev',
      '500 rupaye sev',
      'movie entry 300',
    ]) {
      const analysis = analyzeVoiceSaveCommand(food);
      expect(analysis.intent, food).toBe('none');
      expect(analysis.suggestedCorrection, food).toBeUndefined();
    }
  });

  it('offers a 1-tap auto-correct suggestion instead of silent auto-save for snack-context "60 tamatar sev"', () => {
    const { command, decision } = evalUtterance('60 tamatar sev');
    expect(command.intent).toBe('none');
    expect(command.cleanedText).toBe('60 tamatar sev');
    expect(command.suggestedCorrection).toMatchObject({
      heard: 'sev',
      correctedTo: 'save',
      cleanedText: '60 tamatar',
      isStandaloneCommand: false,
      source: 'phonetic_dictionary',
    });
    expect(decision.action).toBe('review');

    // Explicit comma pause or "karo" removes ambiguity and auto-saves directly
    const paused = evalUtterance('60 tamatar, sev');
    expect(paused.command.intent).toBe('save');
    expect(paused.decision).toEqual({ action: 'direct_save', reason: 'voice_command' });

    const withVerb = evalUtterance('60 tamatar sev karo');
    expect(withVerb.command.intent).toBe('save');
    expect(withVerb.decision).toEqual({ action: 'direct_save', reason: 'voice_command' });
  });

  it('keeps fuzzy negative commands strictly blocked and never auto-saves colliding English/Hindi words', () => {
    for (const neg of ['sev mat karo', 'safe mat karo', '62 nashta sev mat karo', 'सेब मत करो', 'શેવ ન કરો']) {
      const { command, decision } = evalUtterance(neg);
      expect(command.intent, neg).toBe('negative');
      expect(decision.action, neg).toBe('review');
    }

    for (const nonCmd of ['500 petrol sale', '500 petrol sab', '500 mandir seva', '100 haircut shave']) {
      const analysis = analyzeVoiceSaveCommand(nonCmd);
      expect(analysis.intent, nonCmd).toBe('none');
    }
  });

  it('promotes exact "save" from speech recognition alternatives only when numeric amounts match', () => {
    // Same amount (500): promotes exact "save" from alternative #2
    const match = evalUtterance('500 petrol sev', ['500 petrol sev', '500 petrol save']);
    expect(match.command.intent).toBe('save');
    expect(match.command.autoCorrection).toEqual({
      heard: 'sev',
      correctedTo: 'save',
      source: 'speech_alternative',
      confidence: 'high',
    });
    expect(match.decision).toEqual({ action: 'direct_save', reason: 'voice_command' });

    // Even when primary was snack-context "60 tamatar sev", exact alt "60 tamatar save" resolves it safely
    const snackAlt = evalUtterance('60 tamatar sev', ['60 tamatar sev', '60 tamatar save']);
    expect(snackAlt.command.intent).toBe('save');
    expect(snackAlt.command.autoCorrection?.source).toBe('speech_alternative');
    expect(snackAlt.decision).toEqual({ action: 'direct_save', reason: 'voice_command' });

    // Different amount (500 vs 5000): MUST NOT adopt alternative's amount or command
    const mismatch = evalUtterance('500 petrol', ['500 petrol', '5000 petrol save']);
    expect(mismatch.command.intent).toBe('none');
    expect(mismatch.decision.action).toBe('review');

    // Primary negative command MUST NOT be overridden by a positive alternative
    const negPrimary = evalUtterance('500 petrol save mat karo', [
      '500 petrol save mat karo',
      '500 petrol save',
    ]);
    expect(negPrimary.command.intent).toBe('negative');
    expect(negPrimary.decision.action).toBe('review');
  });

  it('respects voiceSaveOnCommand OFF and wires multi-alternative capture on Web and Android', () => {
    const offRes = evalUtterance('500 petrol sev', ['500 petrol sev', '500 petrol save'], false);
    expect(offRes.command.intent).toBe('save');
    expect(offRes.decision.action).toBe('review');

    const sheetSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/voice/VoiceEntrySheet.tsx'),
      'utf8',
    );
    expect(sheetSrc).toContain('rec.maxAlternatives = 5');
    expect(sheetSrc).toContain('analyzeVoiceSaveCommandWithAlternatives');
    expect(sheetSrc).toContain('autoCorrectedNote');
    expect(sheetSrc).toContain('suggestedCmd');

    const mainKt = fs.readFileSync(
      path.resolve(process.cwd(), 'android/app/src/main/java/in/paisabachao/app/MainActivity.kt'),
      'utf8',
    );
    expect(mainKt).toContain('EXTRA_MAX_RESULTS, 5');
    expect(mainKt).toContain('put("alternatives", JSONArray(alternatives))');
  });

  it('REGRESSION: never auto-saves when an alternative changes amount, type, date, category, or description', () => {
    const cases: Array<[string, string[], string]> = [
      // Amount changes (digits, spoken words, extra item)
      ['500 petrol sev', ['500 petrol sev', '5000 petrol save'], 'digit amount change (fuzzy primary)'],
      ['500 petrol', ['500 petrol', '5000 petrol save'], 'digit amount change (no cmd primary)'],
      ['paanch sau petrol sev', ['paanch sau petrol sev', 'chhe sau petrol save'], 'spoken amount change'],
      ['500 petrol sev', ['500 petrol sev', '500 petrol aur 200 chai save'], 'extra item & amount change'],
      ['500 petrol sev', ['500 petrol sev', '5000 petrol'], 'non-save alt changes amount'],
      // Income / expense type changes
      ['500 salary sev', ['500 salary sev', '500 salary aayi save'], 'expense vs income cue added'],
      ['500 bonus diya sev', ['500 bonus diya sev', '500 bonus aayi save'], 'expense flipped to income'],
      ['500 petrol', ['500 petrol', '500 petrol salary aayi save'], 'income cue injected'],
      ['500 salary sev', ['500 salary sev', '500 salary aayi'], 'non-save alt adds income cue'],
      ['500 salary sev', ['500 salary sev', '500 salary diya'], 'non-save alt flips income to expense'],
      // Date changes
      ['500 petrol sev', ['500 petrol sev', 'kal 500 petrol save'], 'date added'],
      ['kal 500 petrol sev', ['kal 500 petrol sev', 'aaj 500 petrol save'], 'yesterday flipped to today'],
      ['500 petrol sev', ['500 petrol sev', 'tomorrow 500 petrol save'], 'future date injected'],
      ['500 petrol sev', ['500 petrol sev', 'kal 500 petrol'], 'non-save alt changes date'],
      // Category changes
      ['500 petrol sev', ['500 petrol sev', '500 grocery save'], 'Fuel changed to Grocery'],
      ['500 petrol', ['500 petrol', '500 medicine save'], 'Fuel changed to Medicine'],
      // Description changes (EN / Hinglish / HI / GU)
      ['500 petrol sev', ['500 petrol sev', '500 diesel save'], 'petrol changed to diesel'],
      ['500 petrol', ['500 petrol', '500 diesel save'], 'petrol changed to diesel (no cmd primary)'],
      ['62 nashta sev', ['62 nashta sev', '62 nasta save'], 'description spelling changed'],
      ['500 petrol sev', ['500 petrol sev', '500 indian oil petrol save'], 'description expanded'],
      ['500 पेट्रोल सेब', ['500 पेट्रोल सेब', '500 डीजल सेव'], 'Hindi description changed'],
      ['ચા 20 શેવ કરો', ['ચા 20 શેવ કરો', 'કોફી 20 સેવ કરો'], 'Gujarati description changed'],
      // Payment method change
      ['500 petrol cash sev', ['500 petrol cash sev', '500 petrol upi save'], 'payment method changed'],
      // Primary has NO Save/Add/Entry command word (must NOT invent save command)
      ['500 petrol', ['500 petrol', '500 petrol save'], 'no command word in primary'],
      ['petrol', ['petrol', 'save'], 'single non-command word vs save'],
      ['500', ['500', 'save'], 'single amount vs save'],
      // Mixed matching alt + conflicting alt MUST still block auto-save
      ['500 petrol sev', ['500 petrol sev', '500 petrol save', '500 diesel save'], 'mixed matching + conflicting alt'],
      ['500 petrol sev', ['500 petrol sev', '500 petrol save', '500 petrol save mat karo'], 'matching + negative alt'],
      // Standalone fuzzy command vs non-command content alt
      ['sev', ['sev', '500 petrol'], 'standalone fuzzy vs content alt'],
    ];

    for (const [primary, alts, label] of cases) {
      const res = evalUtterance(primary, alts, true, false);
      expect(res.command.intent, `${label}: ${primary}`).not.toBe('save');
      expect(res.decision.action, `${label}: ${primary}`).toBe('review');
    }

    // Even when quickVoiceSave opt-in is ON, a conflicting alternative must force review
    const quickBlocked = evalUtterance(
      '500 petrol',
      ['500 petrol', '500 diesel save'],
      true,
      true,
    );
    expect(quickBlocked.decision.action).toBe('review');

    const quickAmountBlocked = evalUtterance(
      '500 petrol sev',
      ['500 petrol sev', '5000 petrol save'],
      true,
      true,
    );
    expect(quickAmountBlocked.decision.action).toBe('review');

    // Valid command-spelling-only corrections (Save / Add / Entry) STILL auto-save
    for (const [primary, alts, expectedHeard, expectedCorrected] of [
      ['500 petrol ad', ['500 petrol ad', '500 petrol add'], 'ad', 'add'],
      ['500 petrol entri', ['500 petrol entri', '500 petrol entry'], 'entri', 'entry'],
      ['500 पेट्रोल सेब', ['500 पेट्रोल सेब', '500 पेट्रोल सेव'], 'सेब', 'सेव'],
      ['ચા 20 શેવ કરો', ['ચા 20 શેવ કરો', 'ચા 20 સેવ કરો'], 'શેવ', 'સેવ'],
      ['sev', ['sev', 'save'], 'sev', 'save'],
    ] as const) {
      const ok = evalUtterance(primary, [...alts], true, false);
      expect(ok.command.intent, primary).toBe('save');
      expect(ok.command.autoCorrection, primary).toEqual({
        heard: expectedHeard,
        correctedTo: expectedCorrected,
        source: 'speech_alternative',
        confidence: 'high',
      });
      if (primary !== 'sev') {
        expect(ok.decision, primary).toEqual({ action: 'direct_save', reason: 'voice_command' });
      }
    }
  });
});
