# UI/UX Enhancements Design Specification

## Goal

Elevate the RenderQ user experience from an operational prototype to a polished, intuitive, and responsive image editing workstation. This adds high-demand workflow actions (direct file downloading, reverting edits), interactive canvas improvements (drag-and-drop upload, processing state feedback), intelligent form assistance (dynamic dimension defaults, inline overlay uploading for composites), and real-time comparison metrics.

---

## 1. Architecture & Backend Additions

### Revert to Original (`POST /images/:id/revert`)
- **Endpoint:** `POST /images/:id/revert`
- **Controller & Service:**
  - Validates that the target `image_sessions` record exists.
  - Checks that there is no active job (`status IN ('QUEUED', 'PROCESSING')`) on the session, returning `409 Conflict` if one is running.
  - Copies the immutable `original_path` file over the `current_path` in local storage.
  - Updates the `image_sessions` record:
    - `current_width = original_width`
    - `current_height = original_height`
    - `current_format = original_format`
    - `current_mime_type = original_mime_type`
    - `current_size_bytes = original_size_bytes`
    - `revision = revision + 1`
    - `updated_at = now()`
  - Returns `200 OK` with the serialized updated `ImageSessionResponse`.

---

## 2. Frontend Components & Layout

### Header Enhancements
- **Download Action (`<LuDownload />`):**
  - Appears in the top navigation bar when `imageSession` is present.
  - Downloads the current revision image stream (`GET /images/:id/current?revision=<rev>`) using `<original_name>-r<revision>.<current_ext>` as default filename.
- **Revert to Original Action (`<LuRotateCcw />`):**
  - Visible and enabled when `imageSession.revision > 0` and no active job is processing.
  - Invokes `POST /images/:id/revert` and updates the React state to the newly returned session.

### Canvas UX Enhancements
- **Drag & Drop Upload:**
  - Standard HTML5 drag-and-drop listener on the main canvas drop zone (`onDragEnter`, `onDragOver`, `onDragLeave`, `onDrop`).
  - Renders an active highlighted border overlay with *"Drop image to upload"* prompt during drag hover.
  - Triggers image upload on drop (for both new session creation and replacing the current image).
- **Processing / Loading State:**
  - When `hasActiveJob` is true (`QUEUED` or `PROCESSING`):
    - Applies a frosted glass backdrop filter (`backdropFilter: blur(4px)`) over the canvas image.
    - Displays a centered spinner and status pill: *"Worker is processing..."*.

### Form & Sidebar Enhancements
- **Dynamic Dimension Autofill:**
  - In `RESIZE_IMAGE` and `CROP_IMAGE`, dynamically computes default values and placeholders from `imageSession.current_width` and `imageSession.current_height`.
  - Resets / updates when a new image session is selected or when a job completion updates dimensions.
- **Inline Composite Overlay Picker:**
  - For `COMPOSITE_IMAGE`, embeds an inline file input button (*"Choose Overlay Image"*).
  - Automatically uploads the selected overlay image via `POST /images` in the background, renders an overlay thumbnail preview chip, and populates `overlayImageSessionId`.
  - Retains an expandable manual session ID input for power users.

### Footer Metrics Bar
- **Comparison Stats Display:**
  - **Revision 0:** Shows `<filename> · <width> × <height> px · <size> <format>`.
  - **Revision > 0:** Renders before-and-after comparison metrics:
    `Original: <orig_w>×<orig_h> (<orig_size>) ➔ Current: <curr_w>×<curr_h> (<curr_size>)` along with a badge indicating the percentage size difference (`↓ 74% smaller` or `↑ +15%`).

---

## 3. Error Handling & Edge Cases

1. **Reverting while Job is Active:** Prevented in the UI by disabling the button and enforced on the API by checking active jobs returning `409`.
2. **Unsupported Drag-and-Drop Files:** Non-image dropped files trigger the same client-side validation and server `415 Unsupported Media Type` error banner as standard file selection.
3. **Failed Composite Overlay Upload:** Displays an inline alert in the composite panel if the overlay image upload fails, leaving the main session unaffected.

---

## 4. Verification Plan

### Automated Testing
- **Backend Tests:**
  - Test `POST /images/:id/revert` successfully copying original to current, resetting dimensions/format, and incrementing revision.
  - Test `POST /images/:id/revert` returning `404` for non-existent session and `409` when an active job is queued.
- **Frontend Tests:**
  - Test download URL generation and filename construction.
  - Test drag-and-drop event state handling.
  - Test dynamic dimension placeholder/default generator functions.
  - Test byte difference and dimension formatting utility functions.
  - Test composite overlay upload trigger and session ID binding.

### Manual Verification
- Upload test image, perform resize and convert transformations.
- Verify download button downloads the transformed file.
- Verify drag-and-drop replaces image cleanly.
- Verify Revert button resets the current image back to original dimensions and image stream.
