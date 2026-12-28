import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Platform, Keyboard, Image } from 'react-native';
import { router } from 'expo-router';
import Constants from 'expo-constants';
import * as ImagePicker from 'expo-image-picker';
import { Button, buttonTextClass } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import { useT } from '@/hooks/use-t';
import { prepareSupportScreenshot, releaseSupportScreenshot } from '@/lib/support-screenshot';
import { PYTHON_API_URL } from '@/lib/api-url';
import { supportFeedbackFetch } from '@/lib/support-feedback-fetch';
import {
  PRODUCT_VERSION, PRODUCT_BUILD_NUMBER, supportVersion, supportBuild, supportLanguage, supportOsMajor,
  canSubmitSupportFeedback, makeSupportRequestId, submitSupportFeedback,
  SUPPORT_SUMMARY_LIMIT, SUPPORT_DESCRIPTION_LIMIT, SUPPORT_SCREENSHOT_MAX_COUNT, type SupportScreenshotPart,
  type SupportFeedbackContext, type SupportFeedbackDraft, type SupportSubmitResult,
} from '@langplayer/shared';

export function SupportFeedbackForm({ l1, l2 }: { l1: string; l2?: string }) {
  const t = useT();
  const { user, loading } = useAuth();
  if (loading) return <Text accessibilityLiveRegion="polite" className="text-sm text-muted-foreground">{t('msg.loading')}</Text>;
  if (!user) return <View className="rounded-xl border border-border bg-card p-4 gap-3">
    <Text className="text-xl font-semibold text-foreground">{t('title.support_feedback')}</Text>
    <Text className="text-sm text-muted-foreground">{t('msg.support_feedback_sign_in')}</Text>
    <Button variant="outline" onPress={() => router.push('/login')} accessibilityRole="button">
      <Text className={buttonTextClass('outline')}>{t('action.sign_in')}</Text>
    </Button>
  </View>;
  return <SignedInForm key={user.id} owner={user.id} l1={l1} l2={l2} />;
}

const emptyDraft: SupportFeedbackDraft = { kind: 'bug', summary: '', description: '' };

function SignedInForm({ owner, l1, l2 }: { owner: string; l1: string; l2?: string }) {
  const t = useT();
  const [draft, setDraft] = useState<SupportFeedbackDraft>(emptyDraft);
  const [result, setResult] = useState<SupportSubmitResult | null>(null);
  const [busy, setBusy] = useState(false);
  const flight = useRef<AbortController | null>(null);
  const active = useRef(true);
  const preparing = useRef(false);
  const [loadingScreenshots, setLoadingScreenshots] = useState(false);
  const [screenshotFailed, setScreenshotFailed] = useState(false);
  const shots = useRef<SupportScreenshotPart[]>([]);
  const [screenshots, setScreenshots] = useState<SupportScreenshotPart[]>([]);
  function removeScreenshot(shot: SupportScreenshotPart) {
    releaseSupportScreenshot(shot);
    shots.current = shots.current.filter(s => s !== shot);
    setScreenshots(shots.current);
  }
  function clearScreenshots() {
    shots.current.forEach(shot => releaseSupportScreenshot(shot));
    shots.current = [];
    setScreenshots([]);
    setScreenshotFailed(false);
  }
  const id = useRef<string | null>(null);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; flight.current?.abort(); shots.current.forEach(shot => releaseSupportScreenshot(shot)); shots.current = []; };
  }, []);
  async function selectScreenshots() {
    if (preparing.current || flight.current) return;
    preparing.current = true;
    setLoadingScreenshots(true); setScreenshotFailed(false);
    try {
      const remaining = SUPPORT_SCREENSHOT_MAX_COUNT - shots.current.length;
      if (remaining <= 0) return;
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: remaining, quality: 1, exif: false,
      });
      if (picked.canceled || !active.current) return;
      if (picked.assets.length > remaining) throw new Error('too_many_screenshots');
      for (const asset of picked.assets) {
        const shot = await prepareSupportScreenshot(asset);
        if (!active.current) { releaseSupportScreenshot(shot); return; }
        shots.current = [...shots.current, shot];
        setScreenshots(shots.current);
      }
    } catch { if (active.current) setScreenshotFailed(true); }
    finally {
      preparing.current = false;
      if (active.current) setLoadingScreenshots(false);
    }
  }
  const context: SupportFeedbackContext = {
    platform: Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web',
    version: supportVersion(Constants.expoConfig?.version) ?? supportVersion(PRODUCT_VERSION),
    build: supportBuild(Platform.OS === 'ios' ? Constants.expoConfig?.ios?.buildNumber : Constants.expoConfig?.android?.versionCode)
      ?? supportBuild(PRODUCT_BUILD_NUMBER),
    osVersion: Platform.OS === 'ios' || Platform.OS === 'android' ? supportOsMajor(Platform.Version) : undefined,
    l1: supportLanguage(l1), l2: supportLanguage(l2),
  };
  async function submit() {
    if (flight.current || preparing.current || !canSubmitSupportFeedback(draft) || (result && !result.ok && result.reason === 'conflict')) return;
    const controller = new AbortController();
    flight.current = controller;
    id.current ??= makeSupportRequestId();
    setBusy(true);
    setResult(null);
    Keyboard.dismiss();
    const response = await submitSupportFeedback(
      (url, init) => supportFeedbackFetch(owner, url, init), PYTHON_API_URL, id.current, draft, context, controller.signal, shots.current,
    );
    if (!controller.signal.aborted) {
      setBusy(false);
      setResult(response);
      if (response.ok) { setDraft(emptyDraft); clearScreenshots(); }
    }
    flight.current = null;
  }
  function startNew() {
    id.current = null;
    clearScreenshots();
    setDraft(emptyDraft);
    setResult(null);
  }
  const conflict = result && !result.ok && result.reason === 'conflict';
  const disabled = busy || !!conflict;
  return <View className="rounded-xl border border-border bg-card p-4 gap-3">
    <Text className="text-xl font-semibold text-foreground">{t('title.support_feedback')}</Text>
    <Text className="text-sm text-muted-foreground">{t('msg.support_feedback_privacy')}</Text>
    {result?.ok ? <>
      <Text accessibilityLiveRegion="polite" className="text-foreground">{t('msg.support_feedback_received')}</Text>
      <Text selectable className="font-mono text-xs text-muted-foreground">{result.receiptId}</Text>
      <Button variant="outline" onPress={startNew}><Text className={buttonTextClass('outline')}>{t('action.new')}</Text></Button>
    </> : <>
      <Text className="text-sm font-medium text-foreground">{t('label.type')}</Text>
      <View className="flex-row flex-wrap gap-2">
        {(['bug','feature'] as const).map(kind => {
          const selected = draft.kind === kind;
          return <Button key={kind} variant={selected ? 'default' : 'outline'} disabled={disabled}
            accessibilityRole="button" accessibilityState={{ selected, disabled }}
            onPress={() => setDraft(p => ({ ...p, kind }))}>
            <Text className={buttonTextClass(selected ? 'default' : 'outline')}>{t(kind === 'bug' ? 'action.report_bug' : 'action.request_feature')}</Text>
          </Button>;
        })}
      </View>
      <Text className="text-sm font-medium text-foreground">{t('label.summary')}</Text>
      <Input testID="support-feedback-summary" accessibilityLabel={t('label.summary')} editable={!disabled} value={draft.summary}
        maxLength={SUPPORT_SUMMARY_LIMIT} onChangeText={summary => setDraft(p => ({ ...p, summary }))} />
      <Text className="text-sm font-medium text-foreground">{t('label.description')}</Text>
      <Text className="text-xs text-muted-foreground">{t(draft.kind === 'bug' ? 'msg.support_feedback_bug_hint' : 'msg.support_feedback_feature_hint')}</Text>
      <Textarea testID="support-feedback-description" accessibilityLabel={t('label.description')} editable={!disabled} value={draft.description}
        className="min-h-28" maxLength={SUPPORT_DESCRIPTION_LIMIT}
        onChangeText={description => setDraft(p => ({ ...p, description }))} />
      <Text className="text-sm font-medium text-foreground">{t('label.support_screenshots')} ({screenshots.length}/{SUPPORT_SCREENSHOT_MAX_COUNT})</Text>
      <Text className="text-xs text-muted-foreground">{t('msg.support_screenshot_hint')}</Text>
      <View className="flex-row flex-wrap gap-3">
        {screenshots.map((shot, index) => <View key={shot.preview} className="w-28 gap-1">
          <Image source={{ uri: shot.preview }} accessibilityLabel={`${t('label.support_screenshots')} ${index + 1}`}
            className="h-28 w-28 rounded bg-muted" resizeMode="contain" />
          <Button variant="outline" disabled={disabled || loadingScreenshots} onPress={() => removeScreenshot(shot)}>
            <Text className={buttonTextClass('outline')}>{t('action.remove')}</Text>
          </Button>
        </View>)}
      </View>
      <Button variant="outline" disabled={disabled || loadingScreenshots || screenshots.length >= SUPPORT_SCREENSHOT_MAX_COUNT}
        onPress={() => void selectScreenshots()}>
        <Text className={buttonTextClass('outline')}>{t(loadingScreenshots ? 'msg.loading' : 'action.add_support_screenshots')}</Text>
      </Button>
      {screenshotFailed && <Text accessibilityRole="alert" className="text-sm text-destructive">{t('msg.support_screenshot_invalid')}</Text>}
      <Text className="text-xs text-muted-foreground">{t('label.support_context')}: {Object.values(context).filter(Boolean).join(' · ')}</Text>
      {result && !result.ok && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" className="text-sm text-destructive">
        {t(result.reason === 'conflict' ? 'msg.support_feedback_conflict' : result.reason === 'limit' ? 'msg.support_feedback_limit' : 'msg.support_feedback_retry')}
      </Text>}
      {conflict ? <Button variant="outline" onPress={() => { id.current = null; setResult(null); }}><Text className={buttonTextClass('outline')}>{t('action.new')}</Text></Button>
        : <Button testID="support-feedback-send" accessibilityRole="button" disabled={busy || loadingScreenshots || !canSubmitSupportFeedback(draft)} onPress={() => void submit()}>
          <Text className={buttonTextClass('default')}>{t(busy ? 'msg.loading' : 'action.send')}</Text>
        </Button>}
    </>}
  </View>;
}
