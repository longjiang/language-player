# Translation Keys Reference

## Metadata

- **Arch ID**: ARCH-005
- **Feature**: Translation-key reference for `translations.csv` (every key except `lang.*`)
- **Type**: reference
- **Status**: accepted
- **Created**: 2026-07-24
- **Last Updated**: 2026-12-10
- **ROADMAP Phase**: Cross-cutting (i18n)
- **Scope**: All apps — `translations.csv` is the single source of truth

All keys from translations.csv except lang.* (language name translations).
Use `{$key}` in docs to reference UI strings. At render time these resolve to the locale's CSV translation.

| Key | English |
|---|---|
| `2. Analizę fraza po frazie wyjaśniającą` |  jak tekst jest zbudowany |
| `2. Analizę fraza po frazie wyjaśniającą` |  jak tekst jest zbudowany |
| `2. Eine phraseweise Aufschlüsselung` |  die erklärt |
| `2. Eine phraseweise Aufschlüsselung` |  die erklärt |
| `2. Kifejezésenkénti bontás` |  amely elmagyarázza a szöveg felépítését |
| `2. Kifejezésenkénti bontás` |  amely elmagyarázza a szöveg felépítését |
| `2. Lausekohtainen erittely` |  joka selittää tekstin rakenteen |
| `2. Lausekohtainen erittely` |  joka selittää tekstin rakenteen |
| `2. Пофразовый разбор` |  объясняющий |
| `2. Пофразовый разбор` |  объясняющий |
| `a11y.channel_preferences` | Channel preferences |
| `a11y.click_to_seek` | Click to seek |
| `a11y.menu` | Menu |
| `a11y.next_line` | Next line (→) |
| `a11y.next_video` | Next video (Shift + →) |
| `a11y.pause` | Pause (Space) |
| `a11y.play` | Play (Space) |
| `a11y.play_pronunciation` | Play pronunciation |
| `a11y.previous_line` | Previous line (←) |
| `a11y.previous_video` | Previous video (Shift + ←) |
| `a11y.pronounce` | Pronounce |
| `a11y.remove_from_review` | Remove from review |
| `a11y.rewind_2s` | Rewind 2s (R) |
| `a11y.seek_bar` | Seek bar |
| `a11y.speak` | Speak |
| `a11y.speed` | Speed (M) |
| `a11y.video_info` | Video info |
| `a11y.video_thumbnail` | Video thumbnail |
| `action.add` | Add |
| `action.add_to_playlist` | Add to Playlist |
| `action.all_results` | All Results |
| `action.back` | Back |
| `action.back_to_documentation` | Back to Documentation |
| `action.back_to_login` | Back to login |
| `action.browse` | Browse |
| `action.cancel` | Cancel |
| `action.cancel_auto_renewal` | Cancel Auto-Renewal |
| `action.choose_files` | Choose Files |
| `action.clear_all` | Clear All |
| `action.clear_recent_searches` | Clear |
| `action.clear_words` | Clear Words |
| `action.close` | Close |
| `action.collapse_sidebar` | Collapse sidebar |
| `action.confirm_cancellation` | Confirm Cancellation |
| `action.confirm_deletion` | Confirm Deletion |
| `action.contact_us` | Contact us |
| `action.continue` | Continue |
| `action.copy` | Copy |
| `action.create` | Create |
| `action.create_account` | Create Account |
| `action.delete` | Delete |
| `action.delete_account_permanently` | Permanently Delete Account |
| `action.delete_playlist` | Delete Playlist |
| `action.edit` | Edit |
| `action.email_support` | Email Support |
| `action.expand_sidebar` | Expand sidebar |
| `action.explore_videos` | Explore Videos |
| `action.export` | Export |
| `action.fill_with_sample` | Fill with sample |
| `action.forgot_password` | Forgot password? |
| `action.hide_sidebar` | Hide sidebar |
| `action.keep_account` | Keep Account |
| `action.keep_subscription` | Keep Subscription |
| `action.let_ai_explain` | Let DeepSeek Explain |
| `action.let_chatgpt_explain` | Ask AI |
| `action.like_video` | Like video |
| `action.list_all` | List All |
| `action.load` | Load |
| `action.load_more` | Load More |
| `action.log_in` | Log In |
| `action.log_out` | Log Out |
| `action.login` | Login |
| `action.logout` | Logout |
| `action.more` | More |
| `action.new_note` | New Note |
| `action.new_playlist` | New Playlist |
| `action.next` | Next |
| `action.next_chapter` | Next |
| `action.not_interested` | Not Interested |
| `action.open_in_reader` | Open in Reader |
| `action.photo_library` | Photo Library |
| `action.previous_chapter` | Previous |
| `action.read` | Read |
| `action.regenerate` | Regenerate |
| `action.register` | Register |
| `action.remove_and_resave` | Remove & re-save |
| `action.remove_from_playlist` | Remove from playlist |
| `action.remove_from_saved` | Remove from saved words |
| `action.remove_not_interested` | Remove "Not Interested" |
| `action.rename` | Rename |
| `action.rename_playlist` | Rename Playlist |
| `action.renew` | Renew |
| `action.resend` | Resend |
| `action.resend_code` | Resend Code |
| `action.retry` | Retry |
| `action.save` | Save |
| `action.save_word` | Save word |
| `action.search` | Search |
| `action.search_images` | Search images |
| `action.see_all` | See All |
| `action.select_files` | Select files |
| `action.select_images` | Select images |
| `action.send_reset_link` | Send Reset Link |
| `action.share` | Share |
| `action.show_less` | Show less |
| `action.show_more` | Show more |
| `action.show_sidebar` | Show sidebar |
| `action.sign_in` | Sign In |
| `action.sign_up` | Sign up |
| `action.speak` | Speak |
| `action.start_learning` | Start Learning |
| `action.start_watching` | Start Watching |
| `action.start_writing` | Start Writing |
| `action.stop` | Stop |
| `action.subscribe` | Subscribe |
| `action.table_of_contents` | Table of Contents |
| `action.take_photo` | Take Photo |
| `action.tokenize` | Tokenize |
| `action.translation` | Translation |
| `action.try_again` | Try Again |
| `action.tv_shows` | TV Shows |
| `action.unsubscribe` | Unsubscribe |
| `action.unlike_video` | Unlike video |
| `action.upgrade` | Upgrade |
| `action.upgrade_to_lifetime` | Upgrade to Lifetime |
| `action.upgrade_to_pro` | Upgrade to Pro |
| `action.use_sample_text` | Use Sample Text |
| `action.verify` | Verify |
| `action.verify_email` | Verify Email |
| `action.view_profile` | View Profile |
| `action.watch` | Watch |
| `button.email_support` | Email Support |
| `button.keep_current_time` | Keep Current Time |
| `button.processing` | Processing... |
| `button.purchase` | Purchase |
| `button.reset_time_to_zero` | Reset Time to Zero |
| `duration.annual` | Billed annually. |
| `duration.lifetime` | Never Expires. |
| `duration.monthly` | Billed each month. |
| `email.body` | Please describe your issue or question. |
| `email.subject` | Support Request |
| `email.support_body` | Please describe your issue or question. |
| `email.support_subject` | Support Request |
| `error.cannot_open_url` | Cannot open the forgot password page |
| `error.create_account_failed` | Failed to create account. Please try again. |
| `error.email_exists` | An account with this email already exists. |
| `error.entry_not_found` | Entry not found or dictionary not loaded |
| `error.failed_fetch_videos` | Failed to fetch videos |
| `error.failed_retrieve_password` | Failed to retrieve stored password |
| `error.failed_to_load` | Failed to load ({status}) |
| `error.failed_to_load_items` | Failed to load items: |
| `error.general` | An error occurred |
| `error.generic` | Error |
| `error.invalid_credentials` | Invalid email or password. Please try again. |
| `error.invalid_verification_code` | Invalid verification code. Please try again. |
| `error.language_not_selected` | Language not selected |
| `error.loading_failed` | Loading failed |
| `error.login` | Login Error |
| `error.occurred` | An error occurred |
| `error.passwords_do_not_match` | Passwords do not match |
| `error.payment_problem` | There was a problem with your payment. |
| `error.registration_failed` | Registration failed |
| `error.something_went_wrong` | Something went wrong. Please try again. |
| `error.subs_search_failed` | Subs search failed |
| `error.updating_progress` | Error updating progress: |
| `error.user_info_not_found` | User info not found |
| `error.verification_failed` | Verification failed. |
| `feature.dual_subtitles` | Dual Subtitles |
| `feature.dual_subtitles_desc` | Watch with subtitles in both your native and target language simultaneously. |
| `feature.live_tv` | Live TV |
| `feature.live_tv_desc` | Watch live TV channels in your target language with real-time captions. |
| `feature.see_all_subtitles` | See all subtitles search results beyond the first three. |
| `feature.smart_difficulty` | Smart Difficulty |
| `feature.smart_difficulty_desc` | Videos are automatically ranked by difficulty so you always find content at the right level. |
| `feature.tap_to_dictionary` | Tap-to-Dictionary |
| `feature.tap_to_dictionary_desc` | Tap any word in the subtitles for an instant dictionary lookup with definitions and examples. |
| `feature.use_all_ai` | Use all AI features throughout the app. |
| `feature.view_entire_transcripts` | View entire transcripts beyond the first ten lines. |
| `category.autos_and_vehicles` | Autos & Vehicles |
| `category.comedy` | Comedy |
| `category.education` | Education |
| `category.entertainment` | Entertainment |
| `category.film_and_animation` | Film & Animation |
| `category.gaming` | Gaming |
| `category.howto_and_style` | How-to & Style |
| `category.movies` | Movies |
| `category.music` | Music |
| `category.news_and_politics` | News & Politics |
| `category.nonprofits_and_activism` | Non-profits & Activism |
| `category.people_and_blogs` | People & Blogs |
| `category.pets_and_animals` | Pets & Animals |
| `category.science_and_technology` | Science & Technology |
| `category.sports` | Sports |
| `category.travel_and_events` | Travel & Events |
| `filter.all` | All |
| `filter.all_locales` | All Locales |
| `filter.cefr_a1` | A1 |
| `filter.cefr_a2` | A2 |
| `filter.cefr_b1` | B1 |
| `filter.cefr_b2` | B2 |
| `filter.cefr_c1` | C1 |
| `filter.cefr_c2` | C2 |
| `footnote.currency` | 2. All currencies in US dollars (USD). |
| `footnote.lifetime_assumption` | 1. Assuming you will live longer than 2.4 years. |
| `label.ai_generated` | AI-Generated |
| `label.ai_says` | DeepSeek says: |
| `label.auto_best_available` | Auto (best available) |
| `label.auto_best_for` | Auto (best for {l2}) |
| `label.auto_pause` | Auto-Pause |
| `label.auto_renews` | Auto-renews |
| `label.build_date` | Build Date |
| `label.character_set` | Character set |
| `label.collapse_video` | Collapse Video |
| `label.conjugation` | Conjugation |
| `label.custom_voice` | Custom voice |
| `label.dialog` | Dialog |
| `label.enable_popup_dictionary` | Enable Popup Dictionary |
| `label.environment` | Environment |
| `label.font` | Font |
| `label.free_account` | Free Account |
| `label.gender_label` | Gender: |
| `label.images` | Images |
| `label.karaoke` | Karaoke Mode |
| `label.key_vocabulary` | Key Vocabulary |
| `label.playlist_name` | Playlist name |
| `label.lifetime_one_time` | Lifetime — $169 one-time |
| `label.measure_word` | Measure: |
| `label.native_level` | Native |
| `label.new_cards_per_day` | New cards per day |
| `label.noun_class` | Class: |
| `label.phonetics_conditions` | Show for |
| `label.play_pronunciation_for` | Play {language} Pronunciation |
| `label.pronunciation_voice` | Pronunciation Voice |
| `label.saved` | Saved |
| `label.show_gloss_saved` | Show Quick Gloss |
| `label.show_hanja` | Show Hanja |
| `label.show_hantu` | Show Hán Tự |
| `label.show_interlinear_gloss` | Show Interlinear Gloss |
| `label.show_phonetics` | Show Phonetics |
| `label.show_translation` | Show Translation |
| `label.smooth_scroll` | Smooth Scroll |
| `label.speech_rate` | Speech Rate: {rate}× |
| `label.study_material_format` | {material} Bk.{book} L{lesson} |
| `label.test_voice` | Test Voice |
| `label.text_size` | Text Size |
| `label.textbook_format` | {material} — Book {book}, Lesson {lesson} |
| `label.theme` | Theme |
| `label.tokenized_text_preview` | Preview |
| `label.transcript_mode` | Transcript Mode |
| `label.unknown_user` | User |
| `label.untitled_video` | Untitled |
| `label.untitled_video_full` | Untitled Video |
| `label.version` | Version |
| `label.views_count` | {count} views |
| `level.cefr` | {"1":"CEFR Pre-A1","2":"CEFR A1","3":"CEFR A2","4":"CEFR B1","5":"CEFR B2","6":"CEFR C1","7":"CEFR C2"} |
| `level.cefr.A1` | {"1":"CEFR Pre-A1","2":"CEFR A1","3":"CEFR A2","4":"CEFR B1","5":"CEFR B2","6":"CEFR C1","7":"CEFR C2"} |
| `level.cefr.A2` | {"1":"CEFR Pre-A1","2":"CEFR A1","3":"CEFR A2","4":"CEFR B1","5":"CEFR B2","6":"CEFR C1","7":"CEFR C2"} |
| `level.cefr.B1` | {"1":"CEFR Pre-A1","2":"CEFR A1","3":"CEFR A2","4":"CEFR B1","5":"CEFR B2","6":"CEFR C1","7":"CEFR C2"} |
| `level.cefr.B2` | {"1":"CEFR Pre-A1","2":"CEFR A1","3":"CEFR A2","4":"CEFR B1","5":"CEFR B2","6":"CEFR C1","7":"CEFR C2"} |
| `level.cefr.C1` | {"1":"CEFR Pre-A1","2":"CEFR A1","3":"CEFR A2","4":"CEFR B1","5":"CEFR B2","6":"CEFR C1","7":"CEFR C2"} |
| `level.cefr.C2` | {"1":"CEFR Pre-A1","2":"CEFR A1","3":"CEFR A2","4":"CEFR B1","5":"CEFR B2","6":"CEFR C1","7":"CEFR C2"} |
| `level.exam_cefr` | CEFR |
| `level.exam_hsk` | HSK |
| `level.exam_ielts` | IELTS |
| `level.exam_jlpt` | JLPT |
| `level.exam_topik` | TOPIK |
| `level.hsk` | {"1":"HSK 1","2":"HSK 2","3":"HSK 3","4":"HSK 4","5":"HSK 5","6":"HSK 6","7":"HSK 7-9"} |
| `level.hsk.1` | {"1":"HSK 1","2":"HSK 2","3":"HSK 3","4":"HSK 4","5":"HSK 5","6":"HSK 6","7":"HSK 7-9"} |
| `level.hsk.2` | {"1":"HSK 1","2":"HSK 2","3":"HSK 3","4":"HSK 4","5":"HSK 5","6":"HSK 6","7":"HSK 7-9"} |
| `level.hsk.3` | {"1":"HSK 1","2":"HSK 2","3":"HSK 3","4":"HSK 4","5":"HSK 5","6":"HSK 6","7":"HSK 7-9"} |
| `level.hsk.4` | {"1":"HSK 1","2":"HSK 2","3":"HSK 3","4":"HSK 4","5":"HSK 5","6":"HSK 6","7":"HSK 7-9"} |
| `level.hsk.5` | {"1":"HSK 1","2":"HSK 2","3":"HSK 3","4":"HSK 4","5":"HSK 5","6":"HSK 6","7":"HSK 7-9"} |
| `level.hsk.6` | {"1":"HSK 1","2":"HSK 2","3":"HSK 3","4":"HSK 4","5":"HSK 5","6":"HSK 6","7":"HSK 7-9"} |
| `level.hsk.7` | {"1":"HSK 1","2":"HSK 2","3":"HSK 3","4":"HSK 4","5":"HSK 5","6":"HSK 6","7":"HSK 7-9"} |
| `level.ielts` | {"1":"IELTS 1","2":"IELTS 2","3":"IELTS 3.5","4":"IELTS 5","5":"IELTS 6.5","6":"IELTS 8","7":"IELTS 9"} |
| `level.jlpt` | {"1":"JLPT N5","2":"JLPT N4","3":"JLPT N3","4":"JLPT N2","5":"JLPT N1","6":"JLPT N1","7":"CEFR C2"} |
| `level.jlpt.N1` | {"1":"JLPT N5","2":"JLPT N4","3":"JLPT N3","4":"JLPT N2","5":"JLPT N1","6":"JLPT N1","7":"CEFR C2"} |
| `level.jlpt.N2` | {"1":"JLPT N5","2":"JLPT N4","3":"JLPT N3","4":"JLPT N2","5":"JLPT N1","6":"JLPT N1","7":"CEFR C2"} |
| `level.jlpt.N3` | {"1":"JLPT N5","2":"JLPT N4","3":"JLPT N3","4":"JLPT N2","5":"JLPT N1","6":"JLPT N1","7":"CEFR C2"} |
| `level.jlpt.N4` | {"1":"JLPT N5","2":"JLPT N4","3":"JLPT N3","4":"JLPT N2","5":"JLPT N1","6":"JLPT N1","7":"CEFR C2"} |
| `level.jlpt.N5` | {"1":"JLPT N5","2":"JLPT N4","3":"JLPT N3","4":"JLPT N2","5":"JLPT N1","6":"JLPT N1","7":"CEFR C2"} |
| `level.label` | {levelName} ({examLevelName}) |
| `level.name` | {"1":"Beginner I","2":"Beginner II","3":"Beginner III","4":"Intermediate I","5":"Intermediate II","6":"Advanced I","7":"Advanced II"} |
| `level.topik` | {"1":"Pre-TOPIK 1","2":"TOPIK 1","3":"TOPIK 2","4":"TOPIK 3","5":"TOPIK 4","6":"TOPIK 5","7":"TOPIK 6"} |
| `level.topik.1` | {"1":"Pre-TOPIK 1","2":"TOPIK 1","3":"TOPIK 2","4":"TOPIK 3","5":"TOPIK 4","6":"TOPIK 5","7":"TOPIK 6"} |
| `level.topik.2` | {"1":"Pre-TOPIK 1","2":"TOPIK 1","3":"TOPIK 2","4":"TOPIK 3","5":"TOPIK 4","6":"TOPIK 5","7":"TOPIK 6"} |
| `level.topik.3` | {"1":"Pre-TOPIK 1","2":"TOPIK 1","3":"TOPIK 2","4":"TOPIK 3","5":"TOPIK 4","6":"TOPIK 5","7":"TOPIK 6"} |
| `level.topik.4` | {"1":"Pre-TOPIK 1","2":"TOPIK 1","3":"TOPIK 2","4":"TOPIK 3","5":"TOPIK 4","6":"TOPIK 5","7":"TOPIK 6"} |
| `level.topik.5` | {"1":"Pre-TOPIK 1","2":"TOPIK 1","3":"TOPIK 2","4":"TOPIK 3","5":"TOPIK 4","6":"TOPIK 5","7":"TOPIK 6"} |
| `level.topik.6` | {"1":"Pre-TOPIK 1","2":"TOPIK 1","3":"TOPIK 2","4":"TOPIK 3","5":"TOPIK 4","6":"TOPIK 5","7":"TOPIK 6"} |
| `log.database_already_loaded` | Database already loaded. |
| `log.dictionary_ready` | Dictionary is ready and loaded. |
| `log.downloading` | Downloading... |
| `log.entries_processed` | {count} entries processed. Indexing... |
| `log.failed_load_dictionary` | Failed to load dictionary: {error} |
| `log.loading_dictionary` | Loading the dictionary... |
| `log.processing` | Processing... |
| `msg.ai_pro_feature` | Pro feature: Get AI explanations of words in context. |
| `msg.ai_pro_feature_login` | If you have Pro, please <login>log in</login>. |
| `msg.all_done_desc` | You've reviewed all due cards. Come back later for more reviews, or explore videos to save new words. |
| `msg.all_done_for_now` | All Done for Now! |
| `msg.all_languages` | All Languages |
| `msg.already_have_account` | Already have an account? |
| `msg.auto_renews_in` | Auto-renews in {days} days |
| `msg.cancelling` | Cancelling... |
| `msg.camera_permission_denied` | Camera access is off. Turn it on in Settings to take a photo. |
| `msg.chapters` | chapters |
| `msg.character_set_desc` | Choose between simplified and traditional Chinese characters for dictionary lookups. |
| `msg.choose_action` | Choose an action |
| `msg.choose_languages` | Choose your languages to get started |
| `msg.confirm_cancel_subscription` | Are you sure you want to cancel your subscription? |
| `msg.confirm_clear_words` | Are you sure you want to remove all saved words? |
| `msg.confirm_delete_playlist` | Delete {title}? This cannot be undone. |
| `msg.confirm_delete_note` | Are you sure you want to delete this note? |
| `msg.confirm_remove_video` | Remove this video from the playlist? |
| `msg.contact_support` | If you have encountered issues, please contact support. |
| `msg.contact_support_if_delayed` | If your subscription doesn't appear within a few minutes, please contact support. |
| `msg.content_tailored` | Content Tailored to You |
| `msg.copy_success` | Text copied to clipboard |
| `msg.creating_account` | Creating account... |
| `msg.days_remaining` | {n} {n, plural, one {day} other {days}} remaining |
| `msg.default_value` | {n} (default) |
| `msg.delete_confirmation` | Are you sure you want to permanently delete your account? You will lose all your saved words and progress. This action cannot be undone. |
| `msg.delete_account_cancel_subscription_first` | Cancel your active subscription before you can delete your account. |
| `msg.delete_account_error` | Could not delete your account. Please try again. |
| `msg.delete_account_irreversible` | This is permanent and cannot be undone. |
| `msg.delete_account_permanent_warning` | This will permanently delete your account and all of your data, including saved words, playlists, watch history, liked videos, progress, and subscription information. |
| `msg.delete_account_type_to_confirm` | Type DELETE to confirm. |
| `msg.dictionary_empty_state` | Search for a word in {l2} to see definitions, pronunciation, and more. |
| `msg.didnt_receive_code` | Didn't receive a code? |
| `msg.discover_the_power_of_comprehensible_input` | Discover the power of Comprehensible Input through hundreds of thousands of videos in over 100 languages. |
| `msg.dont_have_account` | Don't have an account? |
| `msg.dont_have_an_account` | Don't have an account? |
| `msg.drop_epub_here` | Drop an EPUB file here, or click to browse |
| `msg.earlier` | Earlier |
| `msg.enable_popup_dictionary_desc` | Tap any word to see its definition, pronunciation, and examples. |
| `msg.end_of_list` | You've reached the end of the list. |
| `msg.enrich_your_language_learning_journey` | Enrich your language-learning journey |
| `msg.enter_email_for_reset` | Enter your email and we'll send you a reset link. |
| `msg.enter_playlist_name` | Enter a name for the playlist |
| `msg.enter_verification_code` | Please enter the verification code sent to the email |
| `msg.everything_you_need` | Everything you need to learn |
| `msg.existing_subscription_warning` | You currently have an active {planType} plan that will auto-renew. To avoid duplicate charges, you must cancel your existing subscription before purchasing a new one. Would you like to cancel your existing {planType} subscription? |
| `msg.expired` | Expired |
| `msg.expired_label` | (Expired) |
| `msg.expires_in` | Expires in {days} days |
| `msg.expires_on` | expires {date} |
| `msg.explore_media_for` | Explore {l2} Media |
| `msg.failed_to_load_note` | Failed to load note |
| `msg.failed_to_load_url` | Failed to load URL |
| `msg.failed_to_load_watch_history` | Failed to load watch history |
| `msg.find_videos_matched` | Find videos matched to your level |
| `msg.for_term` | for "{term}" |
| `msg.forgot_password` | Forgot password? |
| `msg.getting_ai_response` | Getting response from DeepSeek... |
| `msg.hsk_explanation` | "HSK" is the official Chinese proficiency test, with Level 1 being the lowest and Level 9 being the highest. |
| `msg.initializing` | Initializing... |
| `msg.keep_or_reset_time` | Do you want to keep your current time or reset it to zero? |
| `msg.landing_cta_desc` | Join thousands of learners using authentic videos to master new languages. |
| `msg.landing_hero_badge` | 110+ languages supported |
| `msg.landing_hero_desc` | Watch YouTube videos, movies, and TV shows with interactive dual subtitles. Tap any word for an instant dictionary lookup. Smart difficulty tracking adapts to your level. |
| `msg.landing_hero_title_1` | Learn languages through |
| `msg.landing_hero_title_2` | video |
| `msg.last_epub` | Last opened: {name} |
| `msg.lifetime_access` | Lifetime access — enjoy! |
| `msg.live_tv_available` | Live TV available |
| `msg.live_tv_placeholder` | Live TV channels will be ported from the Classic Nuxt app. |
| `msg.live_tv_title` | Live TV — {l2} |
| `msg.live_tv_unavailable` | Live TV is not available for {l2} yet. |
| `msg.loading` | Loading... |
| `msg.loading_conjugations` | Loading conjugations… |
| `msg.loading_review_cards` | Loading review cards... |
| `msg.loading_text` | Loading text... |
| `msg.log_in_to_continue` | Log in to continue learning. |
| `msg.logging_in` | Logging in... |
| `msg.login_to_save_notes` | Log in to save your notes. |
| `msg.lookup_words_desc` | Look up words in {l2} with translations to {l1}. |
| `msg.making_words_interactive` | Making words interactive... |
| `msg.money_back_guarantee` | 14-day money-back guarantee. Questions? |
| `msg.more_queued` | {count, plural, one {more word is queued} other {more words are queued}} for tomorrow's batch. |
| `msg.music_and_entertainment_desc` | Discover music videos and entertainment content to learn {l2} naturally. |
| `msg.music_and_entertainment_for` | Music & Entertainment in {l2} |
| `msg.new_cards_available` | {count, plural, one {new card available} other {new cards available}} today (of {limit}/day). |
| `msg.new_cards_per_day_desc` | Maximum number of new words to introduce each day. |
| `msg.next_review` | Next review |
| `msg.next_review_date` | Your next review is on {date}. |
| `msg.no_active_subscription` | No active subscription found. |
| `msg.no_cards_due` | No Cards Due |
| `msg.no_cards_due_desc` | You have {total} {total, plural, one {card} other {cards}} in your {deck} deck, but none are due for review yet. New cards become available each day. |
| `msg.no_dictionary_entry` | No dictionary entry found for "{word}" |
| `msg.no_episodes` | No episodes found for this show. |
| `msg.no_more_videos` | No more videos |
| `msg.no_liked_videos` | No liked videos yet. |
| `msg.no_notes_yet` | No notes yet. Create one to get started. |
| `msg.no_playlists` | You haven't created any playlists yet. |
| `msg.no_results` | No results found. |
| `msg.no_saved_words` | No words saved yet |
| `msg.no_shows_found` | No TV shows found for this language. |
| `msg.no_translation_yet` | No translation yet. |
| `msg.no_videos_found` | No videos found. Try a different level or check back later. |
| `msg.no_videos_watched` | No videos watched yet. |
| `msg.no_watch_history` | No watch history yet. |
| `msg.liked_videos_description` | Videos you have liked. |
| `msg.playlist_empty` | This playlist is empty. |
| `msg.playlist_name_required` | Please enter a playlist name. |
| `msg.playlist_not_found` | Playlist not found. |
| `msg.playlist_video_count` | Videos: {count} |
| `msg.playlists_description` | Manage your saved video playlists. |
| `msg.no_words_saved` | No words saved yet. |
| `msg.no_words_to_review` | No Words to Review |
| `msg.not_authenticated` | Not authenticated |
| `msg.options` | Options |
| `msg.page_has_no_readable_text` | No readable text was found on this page. It may need JavaScript or a login. |
| `msg.paid_via` | Paid via {processor} |
| `msg.password_reset_sent` | If an account exists for {email}, we've sent a password reset link. |
| `msg.paste_youtube_url` | You can also paste in YouTube URL to import. |
| `msg.pay_once_forever` | Pay once, access forever. |
| `msg.payment_issue_desc` | There was a problem with your payment. This could be due to a network issue or a problem with your payment method. |
| `msg.payment_processing` | Your payment is being processed. This may take a few moments. |
| `msg.payment_received` | Payment received |
| `msg.paypal_available` | PayPal is also available for lifetime purchases. |
| `msg.popular_languages` | Popular |
| `msg.preparing_review_cards` | Preparing review cards... |
| `msg.pro_feature_chatgpt` | Only Pro users can use AI features in Language Player Go. To use this feature, upgrade to Pro. |
| `msg.pro_subscription_active` | Your subscription is active. All Pro features are now unlocked. |
| `msg.pro_transcript` | Upgrade to Pro to view the full transcript! |
| `msg.pro_transcript_limit_reached` | Transcript limit reached. Please upgrade to Pro to access more transcripts. |
| `msg.purchase_confirmation` | Press "Purchase" and you will be asked to confirm your in-app purchase from the Apple App Store. |
| `msg.quiz_mode_desc` | Hide saved words as blanks to test your recall. Tap a blank to reveal the word. |
| `msg.reader_empty_state` | Paste {l2} text, load a URL, or open from an AI explanation. Tap any word to see its dictionary entry. |
| `msg.ready_to_start` | Ready to start learning? |
| `msg.recognizing_text` | Recognizing text... |
| `msg.renewal_failed_contact_support` | Renewal failed. Please contact customer support. |
| `msg.renews_today` | Renews today |
| `msg.result_count` | {count, plural, one {# result} other {# results}} |
| `msg.save_more_words` | Save more words to continue learning. |
| `msg.save_words_to_build_deck` | Save words while watching videos to build your review deck. Tap any word in the subtitles to save it. |
| `msg.saved_from_context` | saved from: |
| `msg.saved_words_desc` | {count} words saved in {l2} |
| `msg.search_videos_desc` | Search by title or paste a YouTube link to watch videos in {l2}. |
| `msg.search_videos_empty` | Search for videos by title or paste a YouTube link to start watching in {l2}. |
| `msg.sending` | Sending... |
| `msg.set_level_for_recommendations` | Set your current {l2} level for personalized video recommendations. |
| `msg.settings_desc` | Configure your {l1} → {l2} learning experience. |
| `msg.show_definition_desc` | Show the first dictionary definition of each word below the word. |
| `msg.show_gloss_saved_desc` | Show a quick translation above words you have saved to your vocabulary list. |
| `msg.show_phonetics_desc` | Show pinyin, furigana, or pronunciation above words in subtitles and texts. |
| `msg.show_translation_desc` | Show the L1 translation line below each L2 subtitle. |
| `msg.sign_in_to_review` | Sign in to review words. |
| `msg.site_blocks_reading` | This site blocks automated reading. Open the page in your browser instead. |
| `msg.sort_by` | Sort by: {sortBy} |
| `msg.start_learning` | Start learning languages through authentic video content. |
| `msg.subscription_cancel_error` | Error cancelling subscription |
| `msg.subscription_cancel_success` | Subscription successfully cancelled |
| `msg.subscription_expired` | Your subscription has expired. |
| `msg.subscription_explanation` | Currently, monthly and annual subscriptions are not supported as in-app purchase because our server can only handle one-time payments from Apple. To continue the purchase, please choose the Lifetime Plan. |
| `msg.swap_languages` | Swap languages |
| `msg.time_spent_learning` | Spent learning {language} in Language Player |
| `msg.today` | Today |
| `msg.tokenizer_desc` | Tokenization + lemmatization for {l2}. See how text breaks down into individual words and their base forms. |
| `msg.tokenizer_test_desc` | See how text breaks down into individual words and their base forms across the most popular learning languages. |
| `msg.transcript_mode_desc` | Show full interactive transcript instead of subtitles synced to video playback. |
| `msg.translated_subtitles` | Translated subtitles available |
| `msg.translating` | Translating… |
| `msg.tried_lemmas` | Tried lemmas |
| `msg.try_again_or_contact` | Please try again, or contact us for assistance. |
| `msg.tv_shows_desc` | Browse TV shows in {l2} with subtitles. |
| `msg.unrecognized_saved_word` | Unrecognized saved word |
| `msg.unrecognized_saved_word_desc` | This word was saved in a previous version of Language Player and its ID (“{id}”) doesn’t match any current dictionary entry. Remove it below and re-save from the correct entry. |
| `msg.untitled_note` | Untitled |
| `msg.upgrade_text` | Upgrade to Pro to access more videos! |
| `msg.upgrade_to_pro_banner` | Upgrade to Pro for complete transcripts, unlimited word examples, and more. |
| `msg.upgrade_to_pro_desc` | Unlock complete transcripts, unlimited word examples, and more. |
| `msg.use_paypal_classic` | Use PayPal on our classic site |
| `msg.verification_code_sent` | We sent a verification code to {email}. Enter it below. |
| `msg.verifying` | Verifying... |
| `msg.verifying_pro_subscription` | Verifying your Pro subscription... |
| `msg.video_n_of_total` | Video {n} of {total} |
| `msg.video_unavailable` | This video could not be loaded. It may have been removed or made private. |
| `msg.videos_matching` | Videos matching "{searchTerm}" |
| `msg.want_lifetime_access` | Want lifetime access? |
| `msg.watched_progress` | {pct} watched |
| `msg.web_reader_empty_state` | Paste a URL above to read a {l2} webpage, article, or story. |
| `msg.will_auto_renew` | will auto-renew |
| `msg.with_pro_you_can` | With Pro, you can: |
| `msg.you_are_pro` | You're now Pro! |
| `msg.youtube_captions` | YouTube captions available |
| `nav.media` | Media |
| `nav.reading` | Reading |
| `nav.vocab` | Vocab |
| `option.app_store` | App Store |
| `option.bilibili` | Bilibili |
| `option.google_ads` | Online Ads |
| `option.google_play` | Google Play |
| `option.google_search` | Web Search |
| `option.hsk_courses` | HSK Courses |
| `option.instagram` | Instagram |
| `option.other` | Other (Please specify) |
| `option.word_of_mouth` | Word of Mouth |
| `option.youtube` | YouTube |
| `payment.alipay` | Alipay |
| `payment.apple_app_store` | Apple App Store |
| `payment.credit_card` | Credit Card |
| `payment.other` | Other |
| `payment.paypal` | PayPal |
| `payment.stripe` | Stripe |
| `payment.wechat_pay` | WeChat Pay |
| `placeholder.confirm_password` | Confirm Password |
| `placeholder.dict_search_1` | Search {param1} |
| `placeholder.dict_search_2` | Search {param1} or {param2} |
| `placeholder.dict_search_3` | Search {param1}, {param2}, or {param3} |
| `placeholder.dictionary_search` | Enter a word in {language}... |
| `placeholder.email` | Email |
| `placeholder.email_example` | you@example.com |
| `placeholder.enter_text` | Enter text in {l2}... |
| `placeholder.filter` | Filter... |
| `placeholder.filter_by_title` | Filter by title... |
| `placeholder.first_name` | First |
| `placeholder.last_name` | Last |
| `placeholder.more_languages` | More languages ({count}) |
| `placeholder.password` | Password |
| `placeholder.password_min` | Min. 8 characters |
| `placeholder.paste_l1_translation` | Paste {l1} translation here... |
| `placeholder.paste_l2_text` | Paste {l2} text here... (Markdown supported) |
| `placeholder.paste_url` | Paste a URL to read a web page, article, or story in {l2}. |
| `placeholder.please_specify` | Please specify |
| `placeholder.search` | Search... |
| `placeholder.search_all_content` | Search all {language} content |
| `placeholder.search_dots` | Search… |
| `placeholder.search_languages` | Search languages... |
| `placeholder.select_language` | Select a language |
| `placeholder.verification_code` | Verification code |
| `price.annual` | ${price}/yr |
| `price.lifetime` | ${price}/lifetime |
| `price.monthly` | ${price}/mo |
| `prompt.explain_block` | Provide a clear breakdown of the following {l2Code} text. Include: |
| `prompt.explain_block_context` | Provide a clear breakdown of the following {l2Code} text. Include: |
| `prompt.explain_block_header` | Provide a clear breakdown of the following {l2Code} text. Include: |
| `prompt.explain_block_item1` | Its overall meaning in {l1Name} |
| `prompt.explain_block_item2` | A phrase-by-phrase breakdown explaining how the text is constructed |
| `prompt.explain_context_label` | Context |
| `prompt.explain_morphology` |  Give its pronunciation and morphology (or etymology if appropriate). If inflected, give its lemma and inflection; otherwise do not mention inflection or lemma. |
| `prompt.explain_text_label` | Text |
| `prompt.explain_word` | Succinctly explain using {l1Name}, what the {l2Name} ({code}) word {word} means. |
| `prompt.explain_word_context` | Succinctly explain using {l1Name}, what the {l2Name} ({code}) word {word} means in the phrase: {context}. |
| `prompt.explain_word_context_form` | Succinctly explain using {l1Name}, what the {l2Name} ({code}) word {word} (inflected form: {contextForm}) means in the phrase: {context}. |
| `review.again` | Again |
| `review.again_hint` | Forgot entirely |
| `review.context_label` | Context |
| `review.easy` | Easy |
| `review.easy_hint` | Instant recall |
| `review.good` | Good |
| `review.good_hint` | Recalled correctly |
| `review.hard` | Hard |
| `review.hard_hint` | Recalled with difficulty |
| `review.no_definition_available` | No definition available. Look up this word while watching videos. |
| `review.shortcut_hint` | Press {space} to flip, {k1}–{k2} to rate, {enter} to continue |
| `review.show_definition` | Show Definition |
| `review.srs_new` | new |
| `review.srs_review` | review |
| `setting.all_words` | All Words |
| `setting.bigger` | Bigger |
| `setting.captions` | Captions |
| `setting.dark` | Dark |
| `setting.dark_mode` | Dark Mode |
| `setting.display` | Display |
| `setting.fast` | Fast |
| `setting.font_default` | Default |
| `setting.font_sans_serif` | Sans Serif |
| `setting.font_serif` | Serif |
| `setting.hard_words_only` | Hard Words Only |
| `setting.interaction` | Interaction |
| `setting.kana_only` | Kana Only |
| `setting.light` | Light |
| `setting.never` | Never |
| `setting.off` | Off |
| `setting.phonetics` | Phonetics |
| `setting.phonetics_on_top` | On top of word |
| `setting.phonetics_only` | Phonetics Only |
| `setting.phonetics_replace` | Replacing word |
| `setting.pinyin_only` | Pinyin Only |
| `setting.playback` | Playback |
| `setting.pronunciation` | Pronunciation |
| `setting.quiz_mode` | Quiz Mode |
| `setting.review` | Review |
| `setting.romanization` | Romanization |
| `setting.ruby` | Ruby |
| `setting.simplified` | 简体 Simplified |
| `setting.slow` | Slow |
| `setting.smaller` | Smaller |
| `setting.speech` | Speech |
| `setting.system` | System |
| `setting.text_appearance` | Text Appearance |
| `setting.theme` | Theme |
| `setting.traditional` | 繁體 Traditional |
| `setting.word_level_display` | Word-Level Display |
| `sort.most_viewed` | Most Viewed |
| `sort.by_title` | Sort by Title |
| `sort.by_views` | Sort by Views |
| `sort.title` | Title |
| `sort.year` | Year |
| `subscription.annual` | annual |
| `subscription.annual_cap` | Annual |
| `subscription.lifetime` | lifetime |
| `subscription.lifetime_cap` | Lifetime |
| `subscription.monthly` | monthly |
| `subscription.monthly_cap` | Monthly |
| `subtitle.subtitles_unavailable` | Subtitles are not available for this video yet. |
| `subtitle.translating` | Translating… |
| `subtitle.translation_off` | Translation off |
| `subtitle.translation_on` | Translation on |
| `success.code_resent` | Verification code resent to your email. |
| `tab.dictionary` | Dictionary |
| `tab.me` | Me |
| `tab.media` | Media |
| `time.hours` | hours |
| `time.min` | min |
| `time.sec` | sec |
| `time.today` | today |
| `time.tomorrow` | tomorrow |
| `time.yesterday` | yesterday |
| `title.about` | About |
| `title.account` | Account |
| `title.all_categories` | All Categories |
| `title.all_countries` | All Countries |
| `title.annual` | Annual |
| `title.app_name` | Language Player |
| `title.app_settings` | App Settings |
| `title.best_value` | Best Value |
| `title.cancellation_failed` | Cancellation Failed |
| `title.check_email` | Check your email |
| `title.choose_language` | Choose Language |
| `title.choose_payment_method` | Choose payment method |
| `title.choose_your_plan` | Choose Your Plan |
| `title.classifiers` | Classifiers |
| `title.confirm_in_app_purchase` | Confirm Your In-App Purchase |
| `title.conjugations` | Conjugations |
| `title.continue_learning` | Continue Learning {l2Code} |
| `title.create_account` | Create your account |
| `title.current_level` | What's your current {language} level? |
| `title.current_plan` | Current Plan |
| `title.current_subscription_active` | Current Subscription Active |
| `title.date` | Date |
| `title.definitions` | Definitions |
| `title.delete_account` | Delete Account |
| `title.delete_my_account` | Delete My Account |
| `title.dictionary` | Dictionary |
| `title.docs` | Docs |
| `title.email` | Email |
| `title.episodes` | Episodes |
| `title.epub_reader` | EBook Reader |
| `title.examples_from_videos` | Examples from Videos |
| `title.explore` | Explore |
| `title.explore_media` | Explore Media |
| `title.featured` | Featured |
| `title.filter_by_locale` | FILTER BY LOCALE |
| `title.gender` | Gender |
| `title.go_pro` | Go Pro |
| `title.how_did_you_hear` | How did you hear about us? |
| `title.i_learning` | I'm learning |
| `title.i_speak` | I speak |
| `title.language_settings` | Language Settings |
| `title.learning_label` | Learning: |
| `title.leftContext` | Left Context |
| `title.length` | Length |
| `title.lifetime` | Lifetime |
| `title.likes` | Likes |
| `title.liked_videos` | Liked Videos |
| `title.live_tv` | Live TV |
| `title.loading_dictionary` | Loading {language} Dictionary |
| `title.login` | Login |
| `title.logout` | Logout |
| `title.measure_words` | Measure Words |
| `title.monthly` | Monthly |
| `title.music_and_entertainment` | Music & Entertainment |
| `title.my_progress` | My Progress |
| `title.next` | Next |
| `title.notes` | Notes |
| `title.only_lifetime_available` | Only the Lifetime Plan is available in the App Store |
| `title.password` | Password |
| `title.payment_issue` | Payment Issue |
| `title.playlists` | Playlists |
| `title.popularity` | Popularity |
| `title.privacy_policy` | Privacy Policy |
| `title.pro_feature` | Pro Feature |
| `title.queue` | Queue |
| `title.reader` | Reader |
| `title.recent_searches` | Recent Searches |
| `title.recommended` | Recommended |
| `title.register` | Register |
| `title.reset_password` | Reset your password |
| `title.review` | Review |
| `title.rightContext` | Right Context |
| `title.saved_words` | Saved Words |
| `title.search` | Search |
| `title.search_results` | Search Results |
| `title.select_language` | What language would you like to learn? |
| `title.settings` | Settings |
| `title.sort_by` | SORT BY |
| `title.start_learning` | Start Learning |
| `title.subscription` | Subscription |
| `title.subscription_cancelled` | Subscription Cancelled |
| `title.tags` | Tags |
| `title.textbook_appearances` | Textbook Appearances |
| `title.tokenizer_test` | Tokenizer Test |
| `title.transcript` | Transcript |
| `title.trial` | Trial |
| `title.tv_show` | TV Show |
| `title.tv_shows` | TV Shows |
| `title.up_next` | Up Next |
| `title.update_progress` | Update Progress |
| `title.upgrade_to_pro` | Upgrade to Pro |
| `title.verify_your_email` | Verify Your Email |
| `title.video_count` | Video {index} of {total} |
| `title.views` | {numViews} Views |
| `title.watch_history` | Watch History |
| `title.web_reader` | Web Reader |
| `title.welcome` | Welcome to Language Player |
| `title.welcome_back` | Welcome back |
| `title.your_current_plan` | Your Current Plan |
| `video.comments` | Comments |
| `video.likes` | Likes |
| `video.views` | Views |
| `word.hanja` | Hanja |
| `word.kana` | Kana |
| `word.pinyin` | Pinyin |
