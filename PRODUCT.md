# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary:** residents of the municipality who are affected by or witnessing an emergency, often on a phone, under stress, and needing to request help quickly.
- **MDRRMO super admin:** manages requests, response units, and user accounts across the whole portal.
- **MDRRMO personnel:** receives incident reports, validates them, assists the responder agencies, and assigns or advances response units on the dispatch board.
- **Department head:** reads analytics and dispatch metrics without changing records.
- **Agency responder:** signs in for BFP, PNP, or Marine/Coast Guard and accepts or declines incidents routed to their agency.

## Product Purpose

A municipal disaster assistance portal. Residents report an emergency or hazard and receive a reference code they can use to track progress. MDRRMO personnel receive those reports, validate them, dispatch response units, and record the outcome; agency responders receive the incidents relevant to their agency. Success means an affected resident can file a clear, actionable request quickly and see that help is moving.

## Positioning

It closes the loop a plain incident form leaves open: public no-account reporting, a reference-code tracking page, an internal dispatch board with response-unit lifecycle, and agency responder accept/decline routing all share one record. The combination of resident reporting, dispatch coordination, and inter-agency response is the durable claim a generic form or helpdesk tool could not truthfully copy.

## Operating Context

- The service is organized around a fixed list of 34 named barangays; every report is tied to one.
- Residents submit from phones, sometimes in the field, with an optional photo and optional GPS coordinates. Life-threatening emergencies are directed to 911 rather than the form.
- MDRRMO operations use one portal login (`/admin/login`); role determines whether the account lands on the admin dashboard, the personnel board, department analytics, or agency incident inbox.
- Requests carry an urgency level and move through a status lifecycle; response units are tracked as available, deployed, or off duty, and dispatches as assigned, en route, on scene, completed, or cancelled.
- Responders can also act from a per-dispatch link, separate from the signed-in agency inbox.

## Capabilities and Constraints

- Server-rendered Node.js + Express + EJS application backed by Supabase Postgres, with photos in Supabase Storage. No client framework; actions are form posts with CSRF protection.
- Public capabilities: submit an assistance request (category, urgency, barangay, location, optional photo up to 5 MB, optional coordinates, contact details), receive a reference, track a request by reference, and a health endpoint.
- Operational capabilities: super admin dashboard with filtering and pagination, request detail/update/delete, response-unit management, MDRRMO personnel board, department read-only analytics, agency responder inbox with accept/decline, account management, and password change.
- Roles are `admin`, `staff`, `department_head`, and `responder`; responder accounts are bound to BFP, PNP, or Marine/Coast Guard, each mapped to its categories.
- Security and robustness already in place: Helmet CSP, session store in Postgres, bcrypt password hashing, rate limiting on submissions and responder actions, CSRF tokens, and upload cleanup on failure.
- Explicitly undecided: formal hosting/deployment target, expected production scale beyond a single municipality, and any real service-level targets.

## Brand Commitments

- The name **MDRRMO** (Municipal Disaster Risk Reduction and Management Office) and the logo at `public/images/logo.png` are the official identity to preserve.
- Voice is calm, plain, and public-service oriented: short instructions, a persistent "call 911" emergency strip, and no alarmist language.

## Evidence on Hand

- A working implementation of the full report-to-resolution flow, including seed/reset scripts and sample data.
- The official logo asset at `public/images/logo.png`.
- The fixed barangay list in `src/constants.js`.

Absent and not to be fabricated: real testimonials, partner/customer logos, response-time benchmarks, press coverage, or measured outcome statistics.

## Product Principles

1. **Resident speed first.** The public report path is the primary job; every internal feature must not complicate it.
2. **Never block the emergency path.** Make 911 prominent and keep the form short, with optional fields staying optional.
3. **One report, one reference, visible progress.** A resident should always be able to see what is happening with their request.
4. **Clear role boundaries.** Super admin, dispatcher, department head, and agency responder each see exactly the actions they own.
5. **Plain language under stress.** Copy assumes a worried person on a phone, not an operator.

## Accessibility & Inclusion

- Primary users may be stressed, on small phone screens, and in poor conditions. The existing interface uses real labels, inline error text, `aria-invalid`, a skip link, and semantic form controls; preserve and extend these.
