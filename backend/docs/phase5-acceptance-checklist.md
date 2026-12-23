# Phase 5 — manual acceptance checklist (Android)

Run on the APK against a **test** backend (or production only after the deploy steps, with test accounts
you will delete). Use two phones or one phone plus a browser build if you have only one device.

**Setup:**

- **Parent A** (`a@…`) with two children: **Child A1** and **Child A2**.
- **Parent B** (`b@…`) with one child: **Child B1**.
- Two invitation codes made with `npm run invite:hash -- --generate`. Put both hashes in
  `INVITE_CODE_HASHES`.

Tick each line. Write the date, device and anything odd next to it.

## 1. Closed beta

- [ ] Register without a code → message about the invitation code, no account created.
- [ ] Register with a wrong code → a wrong-code message, no account.
- [ ] 6 wrong codes in a row → "too many attempts" message; wait 15 minutes or restart the app server.
- [ ] Register Parent A with code 1, typed in lower case with spaces → works.
- [ ] Register Parent B with code 2 → works.
- [ ] An account created before Phase 5: at login the app asks for a code once; the next login does not.
- [ ] Remove code 2's hash, restart the server → new registrations with code 2 fail; Parent B still signs in.
- [ ] Search the APK for the codes (e.g. unzip it and search the files): they are not there.

## 2. Child: private by default, asking to publish

- [ ] A1 uploads two drawings → they appear in «إبداعاتي» as private; they are not in Explore for A2 or B1.
- [ ] A1 opens one → «اطلب نشرها» → confirm → it shows «بانتظار موافقة ولي الأمر» and «إلغاء طلب النشر».
- [ ] A1 withdraws it → private again. Asks again → pending.
- [ ] A1 edits the title of a pending artwork → still pending. The parent sees the new title.
- [ ] Asking, withdrawing and asking again 6 times within an hour → the 6th says to wait.

## 3. Parent: approve with the privacy notice, reject with a reason

- [ ] The parent area shows the pending count on the dashboard and in «المراجعات» («بانتظار موافقتك»).
- [ ] «موافقة ونشر» opens the privacy notice. The approve button stays disabled until the box is ticked.
- [ ] The notice lists: personal photos/faces, full name, phone numbers, address, school name, other identifying info.
- [ ] After approving: the artwork is in the «المنشورة» tab, and B1 sees it in Explore right away (pull or re-enter).
- [ ] Reject the second one with «تحتاج إلى إكمال» → A1 sees the kind sentence in «إبداعاتي» and a notification.
- [ ] Stale decision: open approvals on phone 1. On phone 2 (as A1) edit the pending artwork. Then approve on
      phone 1 → the app says it changed and shows the new version; nothing is published.
- [ ] Two parents' devices (or two tabs) approve/reject the same request → only the first decision counts.

## 4. Explore (other family)

- [ ] B1 sees A1's artwork with A1's **nickname and avatar only**: no age, no birth date, no parent name.
- [ ] «الأحدث» and «الأكثر تشجيعًا» sort differently once there are encouragements.
- [ ] Search finds the artwork by part of its title; a nonsense search shows the empty state.
- [ ] B1 sends «أحسنت» → count 1; sends it again (tap twice quickly) → still 1; takes it back → 0.
- [ ] A1 sees the count on their own artwork but **not who** sent it; A1 cannot react to their own artwork.
- [ ] Turn on airplane mode while scrolling → error state, no fake data; turn it off → retry works.

## 5. Safety

- [ ] B1 «لا أريد رؤيتها» → gone for B1 only; still visible to A2.
- [ ] B1 «إبلاغ» → choose a reason → gone for B1; the operator sees it in `GET /operator/reports`
      (Postman). The report shows **no** reporter name or id.
- [ ] Operator `remove` → gone from Explore for everyone within one screen change; A1 sees «أُزيلت من الاستكشاف»; A1 cannot ask to publish it again; the parent cannot approve it.
- [ ] Operator `restore` → A1 can ask again (it stays private until approved).
- [ ] Wrong `X-Operator-Key` → 404.
- [ ] Parent A «إيقاف النشر» → gone from B1's Explore after re-entering Explore or reopening the app;
      opening the old details screen shows "not found" and the image is gone.
- [ ] Parent A deactivates A1 → A1's published artworks vanish from B1's Explore, details, images and
      encouragements at once. Reactivate → they come back.
- [ ] Parent A deletes A1 permanently → artworks, images, encouragements A1 sent and received are gone;
      the counts on other artworks drop accordingly.

## 6. Images and sessions

- [ ] Explore images load; in the server log or proxy there is no token in any image URL.
- [ ] Switch from A1 to A2 → A1's private gallery is not visible; Explore reloads for A2.
- [ ] Sign out → sign in as Parent B on the same phone → nothing of Parent A's family appears anywhere.
- [ ] Put the app in the background, unpublish an artwork from another device, bring the app back →
      Explore refreshes and the artwork is gone.

## 7. Regression (Phases 1–4)

- [ ] Login, parent lock after 5 minutes, unlock with the password.
- [ ] Add/edit child, avatars, nicknames only.
- [ ] Upload with progress, cancel, retry; quota messages; delete artwork.

---

# Closed-beta privacy and safety requirements

Confirm all of these before you send the APK to invited families.

**Who can join**

- [ ] `NODE_ENV=production` and invitation codes are required (`INVITE_CODE_REQUIRED` unset or `true`).
- [ ] Only hashes are in `INVITE_CODE_HASHES`. The codes are sent privately, one per family or wave, and
      kept in your password manager.
- [ ] You know how to rotate a code (replace the hash, restart) and how to stop all new sign-ups (replace
      every hash with one from `--generate` and throw that code away, then restart).

**What other children can see**

- [ ] Children are shown only by nickname and predefined avatar. Remind parents: **nicknames, not real
      names**.
- [ ] No ages, birth dates, parent names, emails or family links are exposed (checked in section 4).
- [ ] Children cannot write text to each other: encouragements are predefined and anonymous.

**Control**

- [ ] Nothing is published without a parent's approval and the privacy notice; editing un-publishes.
- [ ] Parents can unpublish or delete at any time; deactivating or deleting a child removes their
      artworks from Explore at once.

**Safety**

- [ ] `OPERATOR_KEY_HASH` is set and the key is in your password manager (not in Postman's shared workspace).
- [ ] Someone checks `GET /operator/reports` at least daily during the beta, and knows the removal steps.
- [ ] Families have a way to contact you (e.g. an email in the invitation message) for urgent removals.

**Data and storage**

- [ ] Images are stored outside `public_html`, served only to signed-in users with `private, no-store`.
- [ ] Backups (files + database) are scheduled; one restore has been rehearsed.

**Tell the families honestly**

- [ ] Explain that the app is a closed beta.
- [ ] Explain that a shared drawing can be unpublished at any time, but a child who already saw it may
      remember it. The app cannot reach into other devices.
- [ ] Explain that photos of faces, names, school uniforms or addresses must never be uploaded.

**Still missing (accepted for the beta)**

- [ ] There are no push notifications and no automatic image moderation.
- [ ] There is no operator dashboard (Postman only).

**Account deletion and password recovery (P3)**

- [ ] SMTP variables set; a test code from `/web/password/forgot` arrives in Gmail's inbox (not spam);
      Email Deliverability shows SPF and DKIM valid.
- [ ] In the app: Login → «نسيت كلمة المرور؟» → code → new password → sign in works, other devices are
      signed out.
- [ ] With a test account: Settings → «حذف الحساب وكل بياناته» → password + confirmation → back to the
      start screen; its artworks are gone from Explore; signing in fails; the confirmation email arrives.
- [ ] `https://moatazhelwa.com/creativity-api/v1/web/account/delete` opens without the app and deletes
      a second test account.
- [ ] Backups older than 30 days are deleted (server Cron Job and copies on your computer).
