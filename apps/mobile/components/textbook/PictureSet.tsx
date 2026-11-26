import React from 'react';
import { View } from 'react-native';
import { type PictureSetStimulus } from '@langplayer/textbooks';
import { PictureOptionTile } from './PictureOptionTile';

/**
 * A lettered grid of pictures the workbook prints as the exercise's vocabulary.
 *
 * This is **not** the answer bank any more: a set a blank answers from is offered in the
 * dialog at the blank and is not rendered here at all (SPEC-095 §Picture choices). What
 * still prints is the set no blank answers from — E ➊/➋'s words, which the dictation asks
 * the student to write — so this is a **reference grid**: the pictures and their tokenized
 * captions, with no pick control and no selection hint, because there is nothing to pick.
 * The captions stay tappable so a word can be looked up.
 */
export function PictureSet({ set }: { set: PictureSetStimulus }) {
  return (
    <View className="flex-row flex-wrap gap-3">
      {set.items.map((item) => (
        <View key={item.letter} className="w-[46%]">
          <PictureOptionTile item={item} interactive={false} />
        </View>
      ))}
    </View>
  );
}
