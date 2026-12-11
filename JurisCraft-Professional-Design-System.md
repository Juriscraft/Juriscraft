# JurisCraft professional design system

JurisCraft should read as one disciplined legal SaaS workspace across public pages, authenticated panels, legal research, learning, teaching and administration. The existing green accent, dark sidebar and serif editorial headings are retained. The system reduces page-level drift and avoids decorative gradients, emoji-dependent meaning and fake data.

## Brand and color roles

| Role | Light token | Dark token | Use |
|---|---|---|---|
| Page background | `--bg` | `--bg` | App and public page canvas |
| Surface | `--surface` | `--surface` | Cards, modals and controls |
| Secondary surface | `--surface-2` | `--surface-2` | Toolbars, table headers and muted blocks |
| Ink | `--ink` | `--ink` | Primary text |
| Muted text | `--muted` | `--muted` | Supporting text and metadata |
| Border | `--border` | `--border` | Dividers and control outlines |
| Accent | `--accent` | `--accent` | Primary actions, focus and selected states |
| Success | `--ok` | `--ok` | Confirmed or completed states |
| Warning | `--warn` | `--warn` | Pending or review states |
| Danger | `--danger` | `--danger` | Errors, destructive actions and rejected states |
| Sidebar | `--sidebar-bg` | `--sidebar-bg` | Authenticated navigation |

Use accent color for hierarchy rather than decoration. Status must always include text or an accessible name, not color alone.

## Typography

Use DM Sans for interface text and Source Serif 4 for page titles and editorial legal content. Use Noto Nastaliq Urdu or Noto Sans Devanagari only on text that needs those scripts. Recommended levels are page title 28–44px, section heading 20–25px, card heading 15–17px, body 14.5–16px, helper text 12–13px, table heading 11–12px and controls 13–14px.

## Layout

The shared content maximum is 1240px with 28px desktop padding and 18px mobile padding. The authenticated sidebar is 240px and the topbar is 56px. Use 8px, 12px, 16px, 24px and 32px spacing steps. Use 8px for compact controls, 12px for cards and 18px for prominent surfaces. Use the existing 480px, 760px and 980px breakpoints, with public navigation beginning its compact treatment before the previous 760px edge case.

## Component rules

Primary buttons use the accent surface and white or dark contrast-aware text. Secondary buttons use a transparent surface with a border. Icon buttons are at least 32px and carry an accessible name. Cards use a surface, border and restrained shadow. Tables use a sticky header where appropriate, clear row dividers, status badges and a bounded overflow region. On mobile, tables either become labelled stacked rows or remain inside a clearly bounded horizontal region.

Tabs must expose selected state and controlled content. Modals must have `role="dialog"`, `aria-modal="true"`, a labelled heading, an accessible close button, Escape handling and focus restoration. Loading, empty and error states must use a consistent state container. Async status messages should use `aria-live` or `role="status"` when the user needs to know that content changed.

## Responsive behavior

Desktop uses two-column editorial layouts and operational grids. Tablet collapses secondary columns, keeps primary actions visible and permits intentional horizontal scrolling for comparison tables. Mobile uses one-column cards, stacked form fields, full-width primary actions, compact navigation and vertically stacked learning content. Layouts must change composition rather than only reduce font sizes.

## Content and data rules

Render only existing data. Do not invent course instructors, duration, progress, materials, notes, payment values or administrative records. When a requested visual region has no backing functionality, label it as a future proposal in documentation rather than rendering a fake action.

## Accessibility baseline

Every form control has a visible label or a programmatic accessible name. Every icon-only button has an `aria-label`. Every expandable control exposes `aria-expanded` and `aria-controls`. Focus remains visible. Inactive views are not focusable. Urdu and Arabic content carries the correct language and direction when required. Contrast, keyboard order, zoom/reflow and screen-reader announcements require browser verification before PASS is claimed.
