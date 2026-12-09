# JurisCraft professional design system

**Status:** Proposed baseline for implementation. Representative existing tokens and surface differences are now verified in the repository; the recommendations below are not yet an approved or implemented design system.

## Design goals

JurisCraft should feel like one product across public pages, authenticated workspace, drafting, research, learning, teaching, and administration. The system should make the current task obvious, reserve strong emphasis for primary actions, and keep legal content readable without changing backend behavior or role rules.

The first implementation pass should consolidate tokens and primitives. It should not introduce new business data or rename existing panel IDs, routes, or data fields.

## Token baseline

Use CSS custom properties in one shared token layer. The exact values should be adjusted against the existing palette once the repository is available.

```css
:root {
  --jc-color-ink-950: #18212b;
  --jc-color-ink-800: #2b3744;
  --jc-color-ink-600: #536170;
  --jc-color-ink-400: #8b98a6;
  --jc-color-surface-0: #ffffff;
  --jc-color-surface-50: #f7f9fb;
  --jc-color-surface-100: #eef2f5;
  --jc-color-border: #d7dee6;
  --jc-color-primary-700: #214f68;
  --jc-color-primary-600: #2b6a88;
  --jc-color-accent-600: #9a6b2f;
  --jc-color-success-700: #286447;
  --jc-color-warning-700: #8a5a16;
  --jc-color-danger-700: #9a3030;
  --jc-focus-ring: 0 0 0 3px rgb(43 106 136 / 28%);

  --jc-font-sans: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  --jc-font-serif: Georgia, "Times New Roman", serif;
  --jc-text-xs: 0.75rem;
  --jc-text-sm: 0.875rem;
  --jc-text-md: 1rem;
  --jc-text-lg: 1.125rem;
  --jc-text-xl: 1.5rem;
  --jc-text-2xl: 2rem;

  --jc-space-1: 0.25rem;
  --jc-space-2: 0.5rem;
  --jc-space-3: 0.75rem;
  --jc-space-4: 1rem;
  --jc-space-5: 1.25rem;
  --jc-space-6: 1.5rem;
  --jc-space-8: 2rem;
  --jc-space-10: 2.5rem;
  --jc-space-12: 3rem;

  --jc-radius-sm: 0.375rem;
  --jc-radius-md: 0.625rem;
  --jc-radius-lg: 0.875rem;
  --jc-shadow-sm: 0 1px 2px rgb(24 33 43 / 8%);
  --jc-shadow-md: 0 8px 24px rgb(24 33 43 / 10%);
  --jc-content-max: 72rem;
  --jc-reading-max: 48rem;
}
```

These values are a starting point only. Existing green, brass/bronze, dark-mode, and public token choices must be compared against the source before replacement. Do not silently overwrite an existing token system.

## Typography and hierarchy

Use the sans family for navigation, controls, metadata, tables, and application chrome. Use the serif family only where the existing product language or legal reading context benefits from it. Keep body text at or above 16px for reading surfaces. Use one clear page title, one section-heading level, and concise supporting text.

Every page should expose its current context in visible text. Authenticated subpanels should have their own visible title even when a quick-switch or sidebar already names them.

## Layout and containers

Use a shared container with full-width background bands and a consistent content edge. Use the reading width for legal text and the wider content width for dashboards, tables, and card grids.

Recommended responsive behavior:

- At 1440px, cap content rather than stretching cards across unused space.
- At 768px, preserve the main task and reduce secondary chrome before reducing readable content.
- At 390px, use one-column content for metrics, forms, cards, and tool controls unless a two-column treatment remains demonstrably readable.
- Keep horizontal scrolling limited to data tables that cannot be meaningfully transformed. Give those tables captions and row/column context.

## Component rules

### Navigation

Use native buttons for expandable groups. Expose `aria-expanded` and `aria-controls`. A mobile drawer must expose its open state, close on Escape, trap focus while open, and return focus to its trigger on close.

Group Teaching Hub and Administration links by task. Preserve existing routing values and role gates. Do not hide a user’s current location without a visible active state.

### Buttons and links

Use one primary action per region. Use secondary and quiet actions for supporting paths. Icon-only controls require an accessible name and a visible focus state. Do not use `href="#"` as a placeholder for an interactive control.

### Cards

Cards should have one heading, a short description, a clear action, and only the metadata that exists. Use status, progress, priority, and due-date treatments only when those values are available from the current data flow.

### Forms

Every input needs a visible label or an equivalent programmatic label. Use `fieldset` and `legend` for related controls such as succession inputs. Convert dense two- and three-column field rows to one-column rows at small widths.

### Tables

Use captions where table purpose is not already clear. Use scoped headers. For mobile, either preserve a labeled horizontal table or transform each row into a labeled record. Do not remove column meaning by hiding headers without adding equivalent labels.

### Tabs and panels

Use the complete tab pattern: `role="tablist"`, `role="tab"`, `aria-selected`, `aria-controls`, and a matching `tabpanel`. Keep active state visible in color and text or border, not color alone.

### Dialogs and drawers

Use `role="dialog"` and `aria-modal="true"` for modal content. Give every dialog a visible heading or programmatic label. Set focus on open, close on Escape, and restore focus on close.

### Status and live regions

Loading, empty, error, save, export, and asynchronous result states should be announced in a concise status region. Do not make an entire large result set live if only a small status message needs announcing.

## Surface-specific application

The public shell should share header, navigation, container, section heading, CTA, card, and footer primitives. Research should share result rows, search controls, reader dialogs, and citation treatments. Learning should share course, module, unit, lecture, and quiz hierarchy. The authenticated shell should share panel headings, toolbar spacing, table density, and drawer behavior. Drafting should retain rich functionality while presenting a smaller primary control set at narrow widths.

## Accessibility acceptance baseline

A surface is ready for visual regression only after the following are true:

- All interactive elements are keyboard reachable.
- Focus is visible and not clipped.
- Controls have accessible names.
- Expanded, selected, pressed, and busy states are exposed where applicable.
- Dialogs and drawers manage focus predictably.
- Color is not the only status signal.
- Text and controls meet the project’s chosen WCAG contrast target.
- Dynamic states are announced without duplicate or excessive speech.
- Direction and language are explicit for Urdu and other localized content.

## Governance

The system must be documented next to the actual token source. Each new exception should name the surface, the reason, and the expected removal path. A design token should not be duplicated in page-level inline styles without a documented exception.


## Existing-source alignment notes

The repository now confirms that the proposed system should extend, not replace blindly, an existing token layer. `styles/main/01-base-tokens.css:5-20` already defines the product palette, DM Sans UI font, Source Serif heading font, radii, shadows, 240px sidebar, and 480/760/980px breakpoints. It also defines dark-mode tokens and focus-visible styling at `:22-49`.

The main consolidation risks are duplicate surface systems and local overrides. `styles/info-page.css:48-54` uses a 760px public container, `workflows.html:6` defines a separate 1080px shell with local colors, `syllabus-shell.html:9` defines a separate 1100px inline container, and `community.css:1` contains a full hard-coded palette. These are source-confirmed examples of token and container drift.

The implementation should retain the existing token names where possible, map public and standalone surfaces into them, and remove local exceptions only after visual and behavior comparison. The system remains a proposed baseline until the product owner approves the token diff.
