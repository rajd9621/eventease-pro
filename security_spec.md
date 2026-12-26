# EventEase Pro — Security Spec

## Data Invariants
1. All `/users/{userId}` profiles contain PII and are readable/writable only by the owning authenticated user (`request.auth.uid == userId`) or a verified admin.
2. Users cannot self-assign `role: "admin"` when creating or updating their own profile.
3. All `/venueQueries/{queryId}` must specify `district` in `['Mumbai', 'Thane', 'Palghar']` and belong to `request.auth.uid`.
4. All `/bookings/{bookingId}` belong strictly to `userId == request.auth.uid`. Non-admins cannot change `status` to `Confirmed` or `Completed`, nor set `paymentStatus` to `Paid`.
5. `/bookings/{bookingId}/messages/{messageId}` enforces the Master Gate pattern by verifying the parent booking exists and belongs to the caller (or caller is admin).
6. `/settings/{settingId}` (payment QR configuration) is publicly readable so confirmed users can scan the QR, and writable only by verified admins.
7. `/venues/{venueId}` is publicly readable and writable only by verified admins.
8. Completed and Cancelled bookings are terminally locked against non-admin updates.

## Dirty Dozen Adversarial Payloads
1. Unauthenticated read of `/users/alice`.
2. Authenticated non-owner read of `/users/alice` by `bob`.
3. Self-privilege escalation: `alice` creates `/users/alice` with `role: "admin"`.
4. Shadow update: `alice` updates `/bookings/b1` injecting extra field `isApproved: true`.
5. Email spoofing: caller with `email: "rajdubey8591@gmail.com"` and `email_verified: false` tries to write `/settings/payment`.
6. Blanket query scrape: `bob` runs `list` on `/bookings` without `where('userId', '==', bob.uid)`.
7. Path ID poisoning: creating `/venueQueries/<200-char-invalid-id!@#>`.
8. Out-of-region query: submitting a `venueQuery` with `district: "Pune"`.
9. Non-admin payment bypass: `alice` updates `/bookings/b1` setting `paymentStatus: "Paid"`.
10. Status shortcutting: `alice` updates `/bookings/b1` setting `status: "Confirmed"`.
11. Cross-booking chat injection: `bob` creates `/bookings/aliceBooking/messages/m1`.
12. Terminal state mutation: `alice` updates `/bookings/cancelledBooking` after cancellation.
