# Build Ledger

Every build of Language Player 3 (`ca.zerotohero.go`): store/TestFlight
uploads and dev (Debug) builds, one row per commit, chronological.

- **Store / TestFlight builds** — every upload to any track of either
  store, sharing one monotonic build number: `3.1.2 — iOS TestFlight (b5,
  consumed) · Android Internal testing (b5, consumed)`. Numbers are never
  reused or decreased (SPEC-076).
- **Dev builds** — always **Debug** configuration (Metro-connected; JS
  served at runtime). Never Release configuration. Format: `dev 4 (Debug;
  active; lp-dev-4-….zip; <sha256>)`. Retention keeps the 3 most recent
  dev builds recoverable in `.dev-builds/` (override: `LP_DEV_BUILD_DIR`);
  older artifacts move to `.dev-builds/archive/` and are marked archived.
  Rows 1–2 are the only historical Release-config dev builds (legacy,
  archived) — no new ones, ever.

| # | Commit | Date | Store / TestFlight builds | Dev builds |
|---|---|---|---|---|
| 1 | 339fcf0e | 2026-08-13 | 3.0.0 — iOS App Store (b1, live) · Android Internal/Closed testing (b1, consumed) · Android Production (b2, live) | — |
| 2 | 97a05bd0 | 2026-08-14 | 3.1.0 — iOS App Store (b3, consumed) · Android Internal testing (b3, consumed) | — |
| 3 | 1c86cd8a | 2026-08-15 | 3.1.1 — iOS TestFlight (b4, consumed) | — |
| 4 | 92a611ed | 2026-08-16 | 3.1.2 — iOS TestFlight (b5, consumed) · Android Internal testing (b5, consumed) · tags v3.1.2, v3.1.2-b5 | — |
| 5 | 3c98c0bd | 2026-08-16 | — | dev 1 (Release-config, legacy; deleted; lp-dev-1-ios-device-3c98c0bd6865.zip; 75ffcf2242dc9ca9f3c293cb0ef63dee9482d8edbea90087baf1f1ca84a3b9c2) · dev 4 (Debug; deleted; lp-dev-4-ios-device-3c98c0bd6865.zip; 8acff05f74d0c135cd0020dab5de5ea937812ac70e08a3861ba4763321a3a1b2) |
| 6 | ddb8cc50 | 2026-08-16 | — | dev 2 (Release-config, legacy; deleted; lp-dev-2-ios-device-ddb8cc50f8d9.zip; 1437ff69da9b72fd366949974ecd036518a6531fdef86f44a71c763d4512e3ea) · dev 5 (Debug; deleted; lp-dev-5-ios-device-ddb8cc50f8d9.zip; 9d66e6cb66b44cd0183540c18ea7d5b5afe8a58edb140745184e1a80136ea1cb) |
| 7 | 88135bde | 2026-08-16 | — | dev 3 (Debug; deleted; lp-dev-3-ios-device-88135bde47af.zip; 6e10c5aed4541adf030f02325001dbe72bf0416388776ea0754446a694d8ea5e) |
| 8 | e64bcf32 | 2026-08-17 | — | dev 6 (Debug; deleted; lp-dev-6-ios-device-e64bcf325739.zip; 72d49156cf3b018f9dd165319ef66d05e3f8aa1aabd971e96b56a63dbaf21183) |
| 9 | abbafdc0 | 2026-08-16 | — | dev 7 (Debug; deleted; lp-dev-7-ios-device-abbafdc0.zip; 3d0c594cc25a4e0c88eb9f080f89be4223837ac8f24924e3b255bc90b06ef321) |
| 10 | 9a23db1c | 2026-08-18 | — | dev 8 (Debug; deleted; lp-dev-8-ios-device-9a23db1c8dea.zip; be3c8020ad81179737112ce85e5510be1c594beb27463d63e4bd0d0fb664bf5e) |
| 11 | 6c12a034 | 2026-08-18 | — | dev 9 (Debug; deleted; lp-dev-9-ios-device-6c12a0348b41.zip; 15b3c7f3727ba1b112021580344b37286844740df75970adedc7ecd7b5fc95cf) |
| 12 | 77ccd8ef | 2026-08-18 | 3.2.1 — iOS TestFlight (b6, consumed) · 3.2.1 — Android Internal testing (b6, consumed) | — |
| 13 | 7f220cf9 | 2026-08-18 | 3.2.2 — iOS testflight (b7, consumed) · 3.2.2 — Android internal (b7, consumed) | — |
| 14 | 0dddc4ba | 2026-08-19 | — | dev 10 (Debug; deleted; lp-dev-10-ios-device-0dddc4ba14fe.zip; 8596df43fe7407a3779402af17c5ccea521a7ec217aefee79a4d5c1ceb0cabe3) |
| 15 | 25c5e426 | 2026-08-19 | 3.2.3 — iOS TestFlight (b8, consumed) · 3.2.3 — Android Internal testing (b8, consumed) | — |
| 16 | 96af02c8 | 2026-08-19 | 3.3.0 — iOS TestFlight (b9, consumed) | — |
| 17 | 56dd0894 | 2026-08-21 | — | dev 11 (Debug; deleted; lp-dev-11-ios-device-56dd08942074.zip; 355ee1f6d2d6e7893c29e1b7a7dba4bdedf29248469716ce61373c5ac5376729) |
| 18 | efaebf55 | 2026-08-21 | 3.3.1 — iOS TestFlight (b10, consumed) · 3.3.1 — Android Internal testing (b10, consumed) | — |
| 19 | b8f9ba0b | 2026-08-22 | — | dev 12 (Debug; deleted; lp-dev-12-ios-device-b8f9ba0bb624.zip; 7ed6de3c217f146a63a0836a3bb4d7c411aa5b0ff3d605dcaf244e6d09bf6fc0) |
| 20 | 3ee53ad9 | 2026-08-21 | 3.3.2 — iOS TestFlight (b11, consumed) | — |
| 21 | 4e9d7176 | 2026-08-22 | — | dev 13 (Debug; deleted; lp-dev-13-ios-device-4e9d717633e9.zip; 1ac86dcd455a633a45c7d9358a4638992516e2d40b9bc9646162b45b67930409) |
| 22 | e36ab809 | 2026-08-22 | — | dev 14 (Debug; deleted; lp-dev-14-ios-device-e36ab8096ad1.zip; 3fb2af1305f999db3a7e89878242002474cb3d9f4cf9c5281047ea77be44f660) |
| 23 | c4d85615 | 2026-08-22 | — | dev 15 (Debug; deleted; lp-dev-15-ios-device-c4d85615eed7.zip; b89001ac519efdab2defbc515ef66582b585f0e43c363d30e1b1ac772343b310) |
| 24 | 59309fb7 | 2026-08-22 | — | dev 16 (Debug; deleted; lp-dev-16-ios-device-59309fb75ee3.zip; 7df3bb7916509e895e774b485bd432a75f144790855dbfabbebd7b6ecda5d115) |
| 25 | a7d1bbca | 2026-08-22 | — | dev 17 (Debug; deleted; lp-dev-17-ios-device-a7d1bbca4042.zip; ba3d3292b2731412e77f024697d9be1201e1112ddca89643c9864066d9f80d78) |
| 26 | 519a1e0e | 2026-08-22 | — | dev 18 (Debug; deleted; lp-dev-18-ios-device-519a1e0ebe79.zip; 8a634be757203caca69f62a323a8008ba83974d49afa6fa630bce8fdc048cbff) |
| 27 | fe329d3d | 2026-08-22 | 3.3.3 — iOS TestFlight (b12, consumed) | — |
| 28 | 5011c677 | 2026-08-23 | — | dev 19 (Debug; deleted; lp-dev-19-ios-device-5011c677be81.zip; 410b96dc73a7187329876a65956d1343d1fad95024643c51377947f59ac432eb) |
| 29 | febdb84a | 2026-08-24 | — | dev 20 (Debug; deleted; lp-dev-20-ios-device-febdb84a1a50.zip; 7db6d5b7562dacc20b47513526a7a865e98b46af5f9ecb00782a965e78cfc4e0) |
| 30 | 344c2155 | 2026-08-24 | — | dev 21 (Debug; deleted; lp-dev-21-ios-device-344c2155386c.zip; 2811bfe49f91c7bc627f97ccf6c14f1d1855c26c8257acf00286d1136c889af6) |
| 31 | f5f87142 | 2026-08-24 | — | dev 22 (Debug; deleted; lp-dev-22-ios-device-f5f87142beb1.zip; d95a96fd83492dbb0562ae2ffb3c3097b120c541638c0c3a0b7fd3a9e284b885) |
| 32 | dbfce4ad | 2026-08-24 | — | dev 23 (Debug; deleted; lp-dev-23-ios-device-dbfce4ad8dbb.zip; 02466cb84819cd3f4ae47f95c21c24907fd73ef44753191fbcb4fee1b929a7ea) |
| 33 | 2d8ccd39 | 2026-08-24 | — | dev 24 (Debug; deleted; lp-dev-24-ios-device-2d8ccd39c37a.zip; a5bc9f26aa34c4b4881a2ab3e168e843b817ec4341a81d587ec44c38e232c60e) |
| 34 | c0d1bedc | 2026-08-24 | — | dev 25 (Debug; deleted; lp-dev-25-ios-device-c0d1bedccc4d.zip; 2241bd1761b0742f6f3062261cc8a92371ee430de039d5ee7f28b67a4bdb0fe9) |
| 35 | ccf27b9e | 2026-08-24 | — | dev 26 (Debug; deleted; lp-dev-26-ios-device-ccf27b9e1450.zip; 6cc8c55d3b4473c0e0844e1ed160fb9b78bd6f059bedccba60d003c038fa11b8) |
| 36 | 57c4d862 | 2026-08-24 | 3.3.4 — iOS TestFlight (b13, consumed) · 3.3.4 — Android Internal testing (b13, consumed) | — |
| 37 | a7b9b1c3 | 2026-08-25 | 3.4.0 — Android Internal testing (b14, consumed) · 3.4.0 — iOS TestFlight (b14, consumed) | — |
| 38 | a9f95469 | 2026-08-27 | — | dev 27 (Debug; archived; lp-dev-27-ios-device-a9f95469f3da.zip; 44ef0901cbb24d8be11ed1b8c5d377223bea9ca0742eb0bb251cf8223a4f0e86) |
| 39 | 01828c34 | 2026-08-27 | 3.4.1 — iOS TestFlight (b15, consumed) · 3.4.1 — Android Internal testing (b15, consumed) | — |
| 40 | 2d8e744c | 2026-08-29 | 3.4.2 — Android internal (b16, consumed) · 3.4.2 — iOS TestFlight (b16, consumed) | — |
| 41 | 3738fedc | 2026-08-29 | 3.4.3 — Android internal (b17, consumed) · 3.4.3 — iOS TestFlight (b17, consumed) | — |
| 42 | 4002fb92 | 2026-08-29 | — | dev 28 (Debug; archived; lp-dev-28-ios-device-4002fb92a0b7.zip; 4c2825f6626d06d5ae7aa3886aaff36d918b2513b0af7be393a950b175fe4389) |
| 43 | e14479e7 | 2026-08-29 | — | dev 29 (Debug; archived; lp-dev-29-ios-device-e14479e78195.zip; fed0e7002bcc488bc130c849230f7dbce9ee0253ca68d318afdf831bb252fe84) |
| 44 | 286d455a | 2026-08-29 | 3.4.4 — iOS TestFlight (b18, consumed) · 3.4.4 — Android Internal testing (b18, consumed) | — |
| 45 | e2e61965 | 2026-08-31 | 3.4.5 — iOS TestFlight (b19, consumed) | — |
| 46 | 7cdbc852 | 2026-09-01 | 3.4.6 — iOS TestFlight (b20, consumed) · 3.4.6 — Android Internal testing (b20, consumed) | — |
| 47 | 79c75149 | 2026-09-03 | — | dev 30 (Debug; archived; lp-dev-30-ios-device-79c751494df8.zip; 3742de1cf4dd248e60de602fdca5b5a78a5d97e47d0102982b567134bba1250e) |
| 48 | 324937e7 | 2026-09-03 | — | dev 31 (Debug; archived; lp-dev-31-android-324937e7113a.apk; 3984d833f277f41f619b031fdb122be8bdfce2813b7d22760bd9ceb65b4b0313) |
| 49 | 90cf86dd | 2026-09-03 | — | dev 32 (Debug; archived; lp-dev-32-android-90cf86ddc628.apk; 13aaf0cb71436514108b93cdf92970e84813d451fba2f97123708218454be8d9) |
| 50 | 3fdcb4f7 | 2026-09-03 | — | dev 33 (Debug; archived; lp-dev-33-android-3fdcb4f7ce64.apk; 191fc7f25ef919b80b840f280c24816367ad0d6805111281df8d1c6b5c64a845) |
| 51 | 3b3a8ee2 | 2026-09-03 | — | dev 34 (Debug; archived; lp-dev-34-android-3b3a8ee27312.apk; ea83c89fd29855932e03125c78e94ffbf55b1effc2b72dccc0efb023869b80de) |
| 52 | c1ae1557 | 2026-09-03 | — | dev 35 (Debug; archived; lp-dev-35-android-c1ae1557790c.apk; 3e7aa4c0a81e36158ba0f3c2fbc7323dbc0682e1405248d8012990772cb389a2) |
| 53 | 19d8369b | 2026-09-08 | — | dev 36 (Debug; archived; lp-dev-36-ios-device-19d8369b980a.zip; 8add57b6c8f7db5611c502f4db44b30142b319ba9ee5d95d6f8e12ad04452c47) |
| 54 | 7806009c | 2026-09-08 | — | dev 37 (Debug; archived; lp-dev-37-android-7806009cc5ec.apk; 65dc0d395fbbdea417f0c16e2c17d52f7c75ffba6a2eba50808d07925b692731) |
| 55 | 74395962 | 2026-09-08 | — | dev 38 (Debug; archived; lp-dev-38-ios-device-7439596290e6.zip; 7d9901363582b6d562535e0618479e33c1c437a85c17f5812bad110ebdf8b03a) |
| 56 | ffac75ce | 2026-09-08 | 3.5.0 — iOS TestFlight (b21, consumed) · 3.5.0 — Android Internal testing (b21, consumed) | — |
| 57 | f6c7ab27 | 2026-09-16 | 3.6.0 — iOS TestFlight (b22, consumed) | — |
| 58 | c9634ffb | 2026-09-16 | — | dev 39 (Debug; archived; lp-dev-39-ios-device-c9634ffb9b32.zip; 4161a8881db30bbf8c48f12966e05c0bf0d7caa9082b87299bc22069bbc9fdd0) |
| 59 | 5aca7f47 | 2026-09-16 | — | dev 40 (Debug; archived; lp-dev-40-ios-device-5aca7f47e8ac.zip; aa0e5e99967fb88de83dcf943c7e5cf133cb75ae5addad28384c1819fb506ac1) |
| 60 | af7921ce | 2026-09-17 | 3.6.1 — iOS TestFlight (b23, consumed) | — |
| 61 | 35db1b6b | 2026-09-17 | 3.6.2 — iOS TestFlight (b24, consumed) | — |
| 62 | 102a7c1d | 2026-09-22 | 3.7.0 — iOS TestFlight (b25, consumed) · iOS App Store (b25, in review since 2026-09-25; releaseType AFTER_APPROVAL) | — |
| 63 | d6f93e7a | 2026-10-01 | 3.7.1 — iOS TestFlight (b26, consumed) | — |
| 64 | cb1a3618 | 2026-10-01 | — | dev 41 (Debug; deleted; lp-dev-41-ios-device-cb1a3618e1d6.zip; 701a965cc793cc4091e580f245574b92036c82a6336e9916afd96f422f7fc596) |
| 65 | f2a134e1 | 2026-10-01 | — | dev 42 (Debug; archived; lp-dev-42-ios-device-f2a134e1ff99.zip; 5d6120a94189fd2e26f33d171e4a0ef17c24a5ea75daf483b6a453ab158cbccd) |
| 66 | 1af62494 | 2026-10-01 | 3.7.2 — iOS TestFlight (b27, consumed) | — |
| 67 | c44aafd2 | 2026-10-06 | 3.7.3 — iOS TestFlight (b28, consumed) · iOS App Store (b28, submitted for review 2026-10-26, review submission `b61afc68`; releaseType AFTER_APPROVAL) | — |
| 68 | 79da10ff | 2026-11-01 | 3.8.0 — iOS TestFlight (b29, consumed) | — |
| 69 | b9b6b597 | 2026-11-08 | 3.9.0 — iOS TestFlight (b30, consumed) | — |
| 70 | 274a8c66 | 2026-11-09 | 3.10.0 — iOS TestFlight (b31, consumed) | — |
| 71 | e35f078e | 2026-11-26 | — | dev 43 (Debug; archived; lp-dev-43-ios-device-e35f078edea4.zip; a4890d3b1f261c3f953f3068d7081ac17c3e3657e10b254531332ce177eaa5fc) |
| 72 | 6be1fafb | 2026-11-26 | — | dev 44 (Debug; archived; lp-dev-44-android-6be1fafb412c.apk; bf6ec752b4d91b71e73c38987b254daf749876891690f954d6272bd1d1de7d1f) |
| 73 | 7e4d2eb4 | 2026-11-26 | — | dev 45 (Debug; archived; lp-dev-45-android-7e4d2eb4ea51.apk; 49d9ce95206aff70cf11a988820941bfa3368d6e2e579df2e8c2c374a29a201a) |
| 74 | 02a5ec4f | 2026-11-26 | — | dev 46 (Debug; archived; lp-dev-46-ios-device-02a5ec4fc775.zip; 5e7896e5242d73129f6650c6ca89f041aa7d60dc59dd98d807713442ac2f1c2c) |
| 75 | d119418c | 2026-11-26 | — | dev 47 (Debug; archived; lp-dev-47-ios-device-d119418c966e.zip; bb7c3af3d56733b02f228581bb8f85c3d52013bcbea6677ebd1b7883724b3e87) |
| 76 | a3a6faa5 | 2026-12-04 | 3.11.0 — iOS TestFlight (b32, consumed) | — |
| 77 | 960a6a6d | 2026-12-06 | 3.12.0 — iOS TestFlight (b33, consumed) | — |
| 78 | 4c811c58 | 2026-12-10 | 3.13.0 — iOS TestFlight (b34, consumed) | dev 48 (Debug; archived; lp-dev-48-android-4c811c58f822.apk; 26642a0b64efa938806bd03efeb93c84fab21e1cf42dd731c1de1ce794cea9eb) |
| 79 | 4be3fc4a | 2026-12-10 | — | dev 49 (Debug; archived; lp-dev-49-ios-device-4be3fc4aecdc.zip; f005a697c3f78b2db025736dc1f4423b1b439310815aeb4c0cb90cf0b30db55d) |
| 80 | 4d911bee | 2026-12-10 | — | dev 50 (Debug; archived; lp-dev-50-ios-device-4d911bee0c2d.zip; 5b70205551edc62b80c1dd6e7225b758a19cb7b58ea74c3283b19fd43f8bc1fb) |
| 81 | 5364449a | 2026-12-10 | — | dev 51 (Debug; archived; lp-dev-51-android-5364449a6e00.apk; 8005fca1d924759f6fbe424fa32bfb13effe4e751d348ad111d9b42af7aa461b) |
| 82 | b080e318 | 2026-12-10 | 3.14.0 — iOS TestFlight (b35, consumed) · 3.14.0 — Android Internal testing (b35, consumed) | — |
| 83 | 63efefc3 | 2026-12-11 | — | dev 52 (Debug; artifact missing 2026-12-11; lp-dev-52-ios-device-63efefc3161d.zip; 05b87c592580a8416f73d577801b4aba5f7fd330aacaa2630fba3be23ae89879) |
| 84 | f56dfe7b | 2026-12-11 | 3.15.0 — iOS TestFlight (b36, consumed) · 3.15.0 — Android Internal testing (b36, consumed) | — |
| 85 | 895e0838 | 2026-12-11 | — | dev 53 (Debug; archived; lp-dev-53-ios-device-895e08388c1e.zip; 85bb4fd6b5fa4046b509abbc6ee0fabfe6960f85cbe5cc7b4430c0da9ecdcf89) |
| 86 | 574c8e7b | 2026-12-11 | 3.16.0 — iOS TestFlight (b37, consumed) · 3.16.0 — Android Internal testing (b37, consumed) | — |
| 87 | 7ba89992 | 2026-12-12 | 3.16.1 — iOS TestFlight (b38, consumed) · 3.16.1 — Android Internal testing (b38, consumed) | — |
| 88 | 1c73e1c2 | 2026-12-12 | 3.16.2 — iOS TestFlight (b39, consumed) · 3.16.2 — Android Internal testing (b39, consumed) | — |
| 89 | 82c173fe | 2026-12-13 | 3.17.0 — iOS TestFlight (b40, consumed) · 3.17.0 — Android Internal testing (b40, consumed) | — |
| 90 | 28c1c4c1 | 2026-12-13 | — | dev 54 (Debug; archived; lp-dev-54-ios-device-28c1c4c1e04d.zip; 9dd202008d989da867db7829e57e6ecd5f672c247db28cd2fa865a391473279c) · dev 55 (Debug; archived; lp-dev-55-android-28c1c4c1e04d.apk; b4f1132dac36fd1b9f60bd872dd2ff8b491a882b66082be3b4d0495b750292bb) |
| 91 | 46fd5f5a | 2026-12-13 | 3.18.0 — iOS TestFlight (b41, consumed) · 3.18.0 — Android Internal testing (b41, consumed) | — |
| 92 | df09dd46 | 2026-12-14 | 3.19.0 — iOS TestFlight (b42, consumed) | — |
| 93 | 2c040a1d | 2026-12-14 | 3.19.1 — iOS TestFlight internal-only (b43, consumed) | — |
| 94 | 38bdf1cc | 2026-12-14 | 3.19.2 — iOS TestFlight internal-only (b44, consumed) | — |
| 95 | 8d6d81ae | 2026-12-14 | 3.20.0 — iOS TestFlight internal-only (b45, consumed) | — |
| 96 | e3af6d2c | 2026-12-14 | 3.21.0 — iOS TestFlight internal-only (b46, consumed) | — |
| 97 | 06c1289d | 2026-12-14 | 3.21.1 — iOS TestFlight internal-only (b47, consumed) | — |
| 98 | b7ae8dec | 2026-12-15 | 3.22.0 — iOS TestFlight internal-only (b48, consumed) | — |
| 99 | c3ca733d | 2026-12-15 | 3.23.0 — iOS TestFlight internal-only (b49, consumed) | — |
| 100 | 964159f1 | 2026-12-16 | 3.23.1 — iOS TestFlight internal-only (b50, consumed) | — |
| 101 | 858508a6 | 2026-12-16 | 3.23.2 — iOS TestFlight internal-only (b51, consumed) | — |
| 102 | 8abed844 | 2026-12-16 | 3.23.3 — iOS TestFlight internal-only (b52, consumed) | — |
| 103 | 446d7f72 | 2026-12-16 | 3.24.0 — iOS TestFlight internal-only (b53, consumed) | — |
| 104 | f32e2152 | 2026-12-16 | 3.24.1 — iOS TestFlight internal-only (b54, consumed) | — |
| 105 | 773949f6 | 2026-12-17 | 3.25.0 — iOS TestFlight internal-only (b55, consumed) | — |
| 106 | ba76b0ce | 2026-12-17 | 3.26.0 — iOS TestFlight internal-only (b56, consumed) | — |
| 107 | 53b9b98c | 2026-12-17 | 3.27.0 — iOS TestFlight internal-only (b57, consumed) | — |
| 108 | 0219e3d8 | 2026-12-18 | 3.28.0 — iOS TestFlight internal-only (b58, consumed) | — |
| 109 | c3f93371 | 2026-12-19 | — | dev 56 (Debug; archived; lp-dev-56-ios-device-c3f933712773.zip; 6592842e38769573dcfe312b1c93480699780a33302aeaf36bf82dd37824cb5d) |
| 110 | dbf1bede | 2026-12-19 | — | dev 57 (Debug; archived; lp-dev-57-ios-device-dbf1beded334.zip; d107ebd928bb7466afc1d8a5203451a5ce9648dc4c84e3ccd61e15823c980e17) |
| 111 | 6e4e3ff2 | 2026-12-19 | 3.29.1 — Android Internal testing (b60, consumed) · 3.29.1 — iOS TestFlight internal-only (b60, consumed) | — |
| 112 | 34003f5b | 2026-12-21 | — | dev 58 (Debug; archived; lp-dev-58-ios-device-34003f5b43d8.zip; b7b5caee31c4a83f93314bf45a6d6e216ab0a2a756e0518333c53f2c911d9ec8) |
| 113 | 4b6afa78 | 2026-12-21 | — | dev 59 (Debug; archived; lp-dev-59-android-4b6afa780089.apk; 254f740b54e166d89d9f11d481db39e22b0eeb0a5bae91e97d308243522d3db1) |
| 114 | 90ab0bd0 | 2026-12-21 | — | dev 60 (Debug; archived; lp-dev-60-android-90ab0bd0cfc3.apk; 11d1dfee74c4a92bc28941203c278a9dd5e442fe468d13441cb2ef89cfa09c70) |
| 115 | c4c632cf | 2026-12-21 | — | dev 61 (Debug; archived; lp-dev-61-ios-device-c4c632cfadec.zip; 9d78b953f587f05554f81ad4661d685320b4615f4d2b103c40a937a42ca1196b) |
| 116 | 0af23466 | 2026-12-21 | — | dev 62 (Debug; archived; lp-dev-62-ios-device-0af234665f3f.zip; e3686c4c47a35eef285c1aa5830ffe0922d537017a705848281bd9dba7e76cf0) |
| 117 | 7df8af4d | 2026-12-21 | — | dev 63 (Debug; archived; lp-dev-63-android-7df8af4dd6f1.apk; 111f526de07dfe38724703a7cab618681a91d4c027f3739f3dce005aab01f9d7) |
| 118 | db66f43f | 2026-12-21 | — | dev 64 (Debug; archived; lp-dev-64-ios-device-db66f43f38f1.zip; f76a3d92873ce6a20c5d9b283acbb3cb5b796168e78aebe2da684a4c4a102820) |
| 119 | 42a8da11 | 2026-12-21 | — | dev 65 (Debug; archived; lp-dev-65-android-42a8da113cad.apk; a0fd7d9f400ed393b4a8057d3a5cad9e1c907a34cac53b3ebfc19dca99c89762) |
| 120 | c19b9eac | 2026-12-21 | — | dev 66 (Debug; archived; lp-dev-66-ios-device-c19b9eac1d35.zip; c0601d7aaa271a4b6ad660addca6a77a57c10f0c38763be2f0caee1b0e763ad2) |
| 121 | 6ec9e427 | 2026-12-21 | 3.30.1 — iOS TestFlight (b62, consumed) | — |
| 122 | 83261f30 | 2026-12-21 | 3.30.1 — iOS TestFlight (b63, consumed) | — |
| 123 | da64dfb8 | 2026-12-21 | — | dev 67 (Debug; active; lp-dev-67-ios-device-da64dfb89cd6.zip; ddc63a59c6801fdc9bd3b802a0ddf6d440a4ebc253205d9092b0c8bab910e18d) |
| 124 | 711d24b9 | 2026-12-21 | 3.30.2 — iOS TestFlight (b64, consumed) · 3.30.2 — Android Internal testing (b64, consumed) · iOS App Store (b64, resubmitted 2026-12-21; d33f117f; AFTER_APPROVAL; Waiting for Review) · Android Production (b64, submitted 2026-12-21; full rollout; Changes in review) | — |
| 125 | cbc271f5 | 2026-12-22 | 3.30.2 — iOS TestFlight (b65, consumed) | — |
| 126 | 8a17e0da | 2026-12-22 | 3.30.3 — iOS TestFlight (b66, consumed) · 3.30.3 — Android Internal testing (b66, consumed) | — |
| 127 | a4ac93d7 | 2026-12-23 | — | dev 68 (Debug; active; lp-dev-68-ios-device-a4ac93d7d41f.zip; e2154f785bd905bd81709b3720097ca436de5f0ca4855e0bf45d4d49d27a41d3) |
| 128 | ebef3b59 | 2026-12-23 | 3.30.4 — iOS TestFlight (b67, consumed) · iOS App Store (b67, resubmitted 2026-12-23; d33f117f; AFTER_APPROVAL; Waiting for Review) | — |
| 129 | 907817bf | 2026-12-24 | 3.31.0 — iOS TestFlight (b68, consumed; VALID, internal testing; en-CA/en-US tester notes verified) | — |
| 130 | f2144a6f | 2026-12-24 | 3.32.0 — iOS TestFlight internal (b69, consumed) | — |
| 131 | 2a25c758 | 2026-12-25 | 3.33.0 — iOS TestFlight (b70, consumed; VALID, internal testing; en-CA/en-US tester notes verified) | — |
| 132 | 29b0c034 | 2026-12-25 | 3.34.0 — iOS TestFlight internal-only (b71, reserved; archive stopped before export/upload; not uploaded) | — |
| 133 | dd346fb8 | 2026-12-25 | 3.34.0 — iOS TestFlight internal-only (b72, consumed; VALID; IN_BETA_TESTING; public group absent; en-CA/en-US tester notes verified) | — |
| 134 | 5ea60d65 | 2026-12-25 | 3.35.0 — iOS TestFlight internal-only (b73, reserved; archive sealed; superseded by owner-approved fresh combined build; not uploaded) | — |
| 135 | 0b3e37a2 | 2026-12-25 | 3.35.1 — iOS TestFlight internal-only (b74, consumed) | — |
| 136 | e96b4348 | 2026-12-26 | — | dev 69 (Debug; active; lp-dev-69-ios-device-e96b43487915.zip; 9b775dc299ad9b5076413e5d90c2a469e65452385935132af06f40d875fce78a) |
| 137 | 0b877e1d | 2026-12-26 | 3.35.2 — iOS TestFlight internal-only (b75, consumed; VALID; IN_BETA_TESTING; en-CA/en-US tester notes verified) | — |
| 138 | 4ede67b9 | 2026-12-27 | 3.36.0 — iOS TestFlight internal-only (b76, consumed; VALID; IN_BETA_TESTING; en-CA/en-US tester notes verified) | — |
| 139 | be6e630d | 2026-12-27 | 3.36.1 — iOS TestFlight internal (b77, consumed) | — |
| 140 | e614389f | 2026-12-28 | 3.36.2 — Android Internal testing and Production (b78, consumed; 10% staged production submitted; API readback inProgress) | — |
| 141 | b3fc9455 | 2026-12-29 | 3.37.0 — iOS TestFlight internal (b79, consumed; VALID; IN_BETA_TESTING; en-CA/en-US tester notes verified) | — |
| 142 | 1fad3b01 | 2026-12-30 | 3.37.1 — iOS TestFlight internal (b80, consumed; VALID; IN_BETA_TESTING; en-CA/en-US tester notes verified) | — |
| 143 | 82fbd34b | 2026-12-30 | 3.37.2 — iOS TestFlight internal (b81, consumed; VALID; IN_BETA_TESTING; en-CA/en-US tester notes verified) | — |

Android build 38 shipped through Play Console → Internal testing → Create new release after the API rejected the foreground-service declaration at commit (ARCH-029 §5.5). Play confirmed availability to internal testers.

## Preserved working builds (deleted 2026-08-29)

Both preserved backups below were physically deleted on 2026-08-29 during a
rolling-window cleanup (dev 26/27/28 are the only retained builds). The
descriptions are kept as a historical record of what they were.

- **2026-08-16 — iPad 10 known-good Debug build** (`LanguagePlayer3-ipad10-working-debug-3.1.0-b3.app.zip`
  in `.dev-builds/ipad10-backup/`; sha256 `17914b24…`; full 142 MB `.app`, debug-dylib split). Reports
  `3.1.0 / b3` in About (version string from the 3.1.0 era, not the actual cut). Contains the native
  paragraph ruby renderer (`RubyTextParagraphView`) and **renders furigana correctly** on iPadOS 26.5.2
  (iPad 10). Extracted from CoreDevice's AppInstallationBinaryDeltas stash (3 identical copies found:
  `1b42e1f4…`, `d894beaa…`, `700da082…`; dylib sha256 `d0eff78e…`). **Deleted 2026-08-29.**
- **2026-08-16 — dev 7 = the working ruby-fix Debug build** (what is installed on the iPad Air M4 after
  the logLineFragments fix). Built from the working tree of the fix (≈`abbafdc0`); note it still
  contains the temporary `getParagraphSnapshotForTag` probe (removed from source in `abbafdc0`) — the
  binary was archived as-is so the exact installed build was recoverable. **Deleted 2026-08-29.**

## Incident log

- **2026-08-16 — Furigana missing in Debug builds (root cause found & fixed).** Debug builds with the
  native paragraph ruby renderer stopped painting readings (base kanji painted, furigana never drew);
  TestFlight 3.1.2 (Release) and the iPad 10 debug build (pre-`088a9439`) were unaffected. Cause:
  commit `088a9439` ("focus ruby diagnostics") added a `#if DEBUG` `logLineFragments` dump in
  `RubyTextParagraphView.layoutSubviews` that accesses `textView.layoutManager` (forcing a TextKit 1
  glyph-layout pass after every layout) — on iPadOS 26.6 that forced pass breaks `CTRubyAnnotation`
  painting in Debug builds (26.5.2 unaffected). Fix: removed the `logLineFragments` machinery from
  `RubyTextParagraphView.swift` (regression guard comment left in place). Debug now renders native
  paragraph ruby with overhang again. Debug-vs-Release variables ruled out along the way:
  `ENABLE_DEBUG_DYLIB` split (monolith still failed), fonts/typeFace, TextKit 1 vs 2, linked
  frameworks, build flags, settings.
- **2026-08-28 — TestFlight e.g. 3.4.1 (b15) black-screens on launch (no root cause; feature discarded).**
  The iOS Release build opens to a black screen with no crash report, while the latest Debug build
  (`dev 27`) runs fine. Device syslog shows a fatal JS exception thrown during bundle evaluation:
  `[runtime not ready]: TypeError: Cannot read property 'timeout' of undefined`. The crash is a
  **Release-build evaluation artifact**: `dev 27` (Debug) and the broken Release ship identical
  mobile source (only the harmless `8270edc3` image-reader view fix separates them), and the
  `.timeout` read could not be attributed to any source line (searched app/shared/`@langplayer`/
  `expo-linking`/`expo-file-system`/`expo-iap`/`axios`/every bundled dep; only `config.timeout`
  and `AbortSignal.timeout` exist). Because the failure was not reproducible in a Debug build and
  couldn't be traced, the OS file-open feature (`6ec2de25`, prime suspect; also the only mobile
  change requiring a native `CFBundleDocumentTypes` rebuild) was **discarded** (revert
  `0b0480ef`), and the docs/arch-013 + specs-089/090 mark it **unimplemented**. Re-adding the
  feature must be revalidated against a Release build before shipping.
- **2026-10-01 — `pod install` silently produced a launch-crashing dev build (dev 41; cause found & fixed).**
  Adding `expo-image-picker` meant re-running `pod install`; the resulting dev 41 installed and launched
  but died immediately — `dyld: Library not loaded: @rpath/React.framework/React`, referenced from
  `Frameworks/ExpoVideo.framework/ExpoVideo`, `App terminated due to signal 6`. The installed app had
  **no `Frameworks/React.framework`** (dev 40, built 2026-09-17, had it). Cause: `rncore.rb`
  (`ReactNativeCoreUtils.artifact_exists`, and the same code in `rndependencies.rb`) decides
  prebuilt-vs-source with a **live `curl` to Maven Central** and requires exactly `200`; the check that
  run returned a redirect/failed, so both pods logged
  `No prebuilt artifacts found, reverting to building from source` / `Building from source: true`.
  React then built as a *static* core while Expo's `EXPO_USE_PRECOMPILED_MODULES` frameworks stayed
  *dynamic* and still linked `@rpath/React.framework` → dyld abort before any JS ran (so the app never
  reached Metro, which is why the installer reported "no device reached Metro"). The check is flaky
  from this network: the same core URL answered `200` once and `301` minutes later.
  **Workaround (used for dev 42):** serve the already-cached tarballs as a local Maven mirror
  (`Pods/ReactNativeCore-artifacts/*.tar.gz`, `Pods/ReactNativeDependencies-artifacts/*.tar.gz`, fetched
  2026-09-17) at the Maven path shape and run `ENTERPRISE_REPOSITORY=http://127.0.0.1:8099 pod install`
  — RN supports that env var in exactly these two files. Both pods then logged
  `Building from source: false` and `Podspec source: …-debug.tar.gz`. **Then re-check the flavors**
  (ARCH-028 § "re-check the prebuilt flavors after `pod install`"): this `pod install` left
  `React.xcframework` Debug (`getDebugPropsDescription` = 11) but **ExpoModulesCore's device slice
  Release while its marker said `debug`**, so the markers were forced to disagree
  (`React-Core-prebuilt/.last_build_configuration` = `Release`; every `*/artifacts/.last_build_configuration` = `release`)
  to make the Debug build swap in the debug tarballs. Verification before install: the staged zip must
  contain `Frameworks/React.framework` (dev 41 had 0 entries, dev 40 had 9), and
  `nm -u …/ExpoModulesCore.framework/ExpoModulesCore | grep -c getDebugPropsDescription` must be `1`.
  dev 41's artifact was deleted; the number is not reused.
- **2026-12-11 — dev 52's artifact went missing; dev 53 rebuilt it (iPad 10 install).** The ledger
  listed dev 52 (`63efefc3`) as active, but its zip was absent from `.dev-builds/`, `.dev-builds/archive/`,
  the Xcode `Debug-iphoneos` output and CoreDevice's `AppInstallationBinaryDeltas` cache, so
  `node scripts/verify-dev-build.mjs latest` failed with *artifact not found* while dev 49 and 50 were
  still on disk — the retention window had kept older builds and lost the newest. Installing was not
  possible from what remained: `apps/mobile/modules/ruby-text/ios/RubyTextParagraphView.swift` gained
  the SPEC-084 selection/token-tap arbitration (`1d6561893`, in dev 52 and HEAD) after dev 50
  (`4d911bee`, 2026-12-10 12:58), so dev 50's native binary predates code that is live on the device.
  Rebuilt as **dev 53** (`895e0838`) and installed on the iPad 10; dev 52's number is not reused.
  Verify the artifact exists before trusting a row: `node scripts/verify-dev-build.mjs latest` re-hashes
  the zip, so a missing file is caught there rather than at install time.
