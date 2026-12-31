# Popup Dictionary

Select a word in a caption or in text you’re studying to look it up without leaving the page. On a phone, tap the word. On the web, click it.

## Choose the right meaning

1. Check the word at the top. Use the **{@speaker}speaker** to hear it or the **{@copy}overlapping squares** to copy it. The dictionary may show a different form below it, such as “run” for “ran”.
2. If several entries match, move across the row of words and choose one. Look at the part of speech to tell similar entries apart.
3. Read the numbered meanings. Choose **{@down}{$action.show_more}** to expand a long definition or **{@up}{$action.show_less}** to shorten it again.
4. Choose the **{@bookmark}bookmark** on the entry you want. A filled bookmark means it’s in [{@saved}{$title.saved_words}](/docs/vocab/saved-words). Selecting it again removes the entry.

If you see **{$label.ai_generated}**, an AI supplied the entry. Compare the meaning with the original sentence.

## Look up another word in the sentence

Open **{@book}{$review.context_label}** (open book) when a sentence is available. If you see only part of it, choose **{$action.show_more}** to see the whole sentence and its translation when enabled.

Select another word in that sentence. Its meanings replace the previous ones in the same popup. For a phrase, select several words together and choose **{@lookup}{$action.look_up}** from the selection menu when available.

## Search inside the popup

Choose the **{@search}magnifying glass**, type a word and select a result. Use **{$action.all_results}** to return to the matches or the **{@back}back arrow** to leave the search. This is handy if a name or expression was split in the wrong place.

## If a saved word has no entry

On the web, **{$msg.unrecognized_saved_word}** means the dictionary can’t match an older saved word. Check the original sentence first. **{$action.remove_and_resave}** removes the old word and its review card. You still need to find the right entry and select its **{@bookmark}bookmark** to save it again.

## Tips

- Choose **{@film}{$label.videos}** (filmstrip) for [spoken examples](/docs/vocab/subs-search) or **{@sparkles}{$action.explain}** (sparkles) for a Pro explanation. Select the linked word to open the full [dictionary entry](/docs/vocab/dictionary).
- If the popup doesn’t appear, open **{@settings}{$title.settings}**, choose **{@display}{$title.display}** and turn on **{$label.enable_popup_dictionary}**.
