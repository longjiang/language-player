import React from 'react';
import type { LemmatizedToken, SavedWordContext } from '@langplayer/shared';
import { Dialog } from './ui/dialog';
import DictionaryCard from './DictionaryCard';
import { t } from '../i18n';

interface DictionaryModalProps {
  token: LemmatizedToken | null;
  l1Code: string;
  l2Code: string;
  contextText?: string;
  cueStartTime?: number;
  cueEndTime?: number;
  videoContext?: boolean;
  generatedContext?: boolean;
  capturedContext?: SavedWordContext;
  videoTitle?: string;
  pageUrl?: string;
  pageTitle?: string;
  linkUrl?: string | null;
  onFollowLink?: (href: string) => void;
  isPro: boolean;
  subLoading: boolean;
  onClose: () => void;
  /** Opens the login dialog when the user taps Save while logged out. */
  onRequireLogin?: () => void;
  /** SPEC-135 EXT-25: stacked lookup from a backticked AI span. */
  onLookupWord?: (word: string, snippet: string, capturedContext?: SavedWordContext) => void;
  onBack?: () => void;
}

/**
 * Web-parity dictionary surface. The lookup remains lazy because the card is
 * mounted only after a token is selected, but it is presented as a modal so
 * the transcript/page surface stays available underneath it.
 */
export const DictionaryModal: React.FC<DictionaryModalProps> = ({
  token,
  l1Code,
  l2Code,
  contextText,
  cueStartTime,
  cueEndTime,
  videoContext,
  generatedContext,
  capturedContext,
  videoTitle,
  pageUrl,
  pageTitle,
  linkUrl,
  onFollowLink,
  isPro,
  subLoading,
  onClose,
  onRequireLogin,
  onLookupWord,
  onBack,
}) => {
  return (
    <Dialog
      open={!!token}
      onOpenChange={(open) => { if (!open) onClose(); }}
      title={token?.text || t('dictionary')}
      closeLabel={t('close')}
      className="lpv-dictionary-dialog"
      showHeader={false}
    >
      {token && (
        <DictionaryCard
          token={token}
          l1Code={l1Code}
          l2Code={l2Code}
          contextText={contextText}
          cueStartTime={cueStartTime}
          cueEndTime={cueEndTime}
          videoContext={videoContext}
          generatedContext={generatedContext}
          capturedContext={capturedContext}
          videoTitle={videoTitle}
          pageUrl={pageUrl}
          pageTitle={pageTitle}
          linkUrl={linkUrl}
          onFollowLink={onFollowLink}
          isPro={isPro}
          subLoading={subLoading}
          onClose={onClose}
          onRequireLogin={onRequireLogin}
          onLookupWord={onLookupWord}
          onBack={onBack}
        />
      )}
    </Dialog>
  );
};

export default DictionaryModal;
