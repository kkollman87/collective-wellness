"use client";

import { useMemo, useRef, useState } from "react";
import { computeCropLayout } from "../../lib/profile-avatar";

const STAGE_SIZE = 240;
const EXPORT_SIZE = 256;

type LoadedPhoto = {
  src: string;
  width: number;
  height: number;
  fileName: string;
};

type AvatarCropperProps = {
  onCropped: (imageDataUrl: string) => void;
  onCancel?: () => void;
};

export default function AvatarCropper({ onCropped, onCancel }: AvatarCropperProps) {
  const [photo, setPhoto] = useState<LoadedPhoto | null>(null);
  const [zoom, setZoom] = useState<number>(1.15);
  const [offsetX, setOffsetX] = useState<number>(0);
  const [offsetY, setOffsetY] = useState<number>(0);
  const [dragging, setDragging] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>("");

  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragStartRef = useRef<{ pointerX: number; pointerY: number; startX: number; startY: number } | null>(null);

  const layout = useMemo(() => {
    if (!photo) return null;
    return computeCropLayout({
      imageWidth: photo.width,
      imageHeight: photo.height,
      viewportSize: STAGE_SIZE,
      zoom,
      offsetX,
      offsetY,
    });
  }, [offsetX, offsetY, photo, zoom]);

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setErrorMessage("");

    if (!file.type.startsWith("image/")) {
      setErrorMessage("Please select a PNG, JPEG, or WebP image file.");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      if (!result) {
        setErrorMessage("Unable to read image file.");
        return;
      }
      const probe = new window.Image();
      probe.onload = () => {
        setPhoto({
          src: result,
          width: probe.naturalWidth || STAGE_SIZE,
          height: probe.naturalHeight || STAGE_SIZE,
          fileName: file.name,
        });
        setZoom(1.15);
        setOffsetX(0);
        setOffsetY(0);
      };
      probe.onerror = () => {
        setErrorMessage("That image could not be decoded. Try a PNG or JPEG photo.");
      };
      probe.src = result;
    };
    reader.onerror = () => {
      setErrorMessage("Failed to load the selected file.");
    };
    reader.readAsDataURL(file);
  }

  function applyClampedOffset(nextX: number, nextY: number, nextZoom = zoom) {
    if (!photo) return;
    const nextLayout = computeCropLayout({
      imageWidth: photo.width,
      imageHeight: photo.height,
      viewportSize: STAGE_SIZE,
      zoom: nextZoom,
      offsetX: nextX,
      offsetY: nextY,
    });
    setOffsetX(nextLayout.clampedX);
    setOffsetY(nextLayout.clampedY);
  }

  function handleZoomChange(nextZoom: number) {
    const clampedZoom = Math.min(3, Math.max(1, Math.round(nextZoom * 100) / 100));
    setZoom(clampedZoom);
    applyClampedOffset(offsetX, offsetY, clampedZoom);
  }

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (!photo || !layout) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setDragging(true);
    dragStartRef.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      startX: layout.clampedX,
      startY: layout.clampedY,
    };
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!dragging || !dragStartRef.current) return;
    const dx = event.clientX - dragStartRef.current.pointerX;
    const dy = event.clientY - dragStartRef.current.pointerY;
    applyClampedOffset(dragStartRef.current.startX + dx, dragStartRef.current.startY + dy);
  }

  function handlePointerUp(event: React.PointerEvent<HTMLDivElement>) {
    if (!dragging) return;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    setDragging(false);
    dragStartRef.current = null;
  }

  function handleApplyCrop() {
    if (!photo || !layout || !imgRef.current) return;
    const canvas = document.createElement("canvas");
    canvas.width = EXPORT_SIZE;
    canvas.height = EXPORT_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setErrorMessage("Canvas cropping is unavailable in this browser.");
      return;
    }

    const exportLayout = computeCropLayout({
      imageWidth: photo.width,
      imageHeight: photo.height,
      viewportSize: EXPORT_SIZE,
      zoom,
      offsetX: (layout.clampedX / STAGE_SIZE) * EXPORT_SIZE,
      offsetY: (layout.clampedY / STAGE_SIZE) * EXPORT_SIZE,
    });

    ctx.clearRect(0, 0, EXPORT_SIZE, EXPORT_SIZE);
    ctx.save();
    ctx.beginPath();
    ctx.arc(EXPORT_SIZE / 2, EXPORT_SIZE / 2, EXPORT_SIZE / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.fillStyle = "#fbf4e8";
    ctx.fillRect(0, 0, EXPORT_SIZE, EXPORT_SIZE);
    ctx.drawImage(
      imgRef.current,
      exportLayout.left,
      exportLayout.top,
      exportLayout.drawWidth,
      exportLayout.drawHeight,
    );
    ctx.restore();

    let dataUrl = canvas.toDataURL("image/jpeg", 0.86);
    if (!dataUrl.startsWith("data:image/")) {
      dataUrl = canvas.toDataURL("image/png");
    }
    onCropped(dataUrl);
  }

  return (
    <div className="avatar-cropper" data-testid="avatar-cropper">
      <div className="avatar-upload-bar">
        <label className="secondary-button avatar-upload-label">
          <span>{photo ? "Choose different photo" : "Upload photo (PNG, JPEG, WebP)"}</span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            aria-label="Upload profile photo"
            data-testid="avatar-file-input"
            onChange={handleFileChange}
          />
        </label>
        {photo && <small className="avatar-file-name">{photo.fileName}</small>}
      </div>

      {errorMessage && (
        <p className="save-warning" role="alert" data-testid="avatar-crop-error">
          {errorMessage}
        </p>
      )}

      {photo && layout ? (
        <div className="avatar-crop-workspace">
          <div className="avatar-crop-stage-wrap">
            <div
              className={dragging ? "avatar-crop-stage dragging" : "avatar-crop-stage"}
              style={{ width: STAGE_SIZE, height: STAGE_SIZE }}
              role="application"
              aria-label="Drag to reposition your photo inside the circular preview"
              data-testid="avatar-crop-stage"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                ref={imgRef}
                src={photo.src}
                alt="Photo crop preview"
                draggable={false}
                className="avatar-crop-img"
                data-testid="avatar-crop-image"
                style={{
                  width: `${layout.drawWidth}px`,
                  height: `${layout.drawHeight}px`,
                  left: `${layout.left}px`,
                  top: `${layout.top}px`,
                }}
              />
              <div className="avatar-crop-mask" aria-hidden="true" />
            </div>
            <small className="avatar-crop-hint">
              Drag photo to pan · Zoom to fit inside circle
            </small>
          </div>

          <div className="avatar-crop-controls">
            <label className="avatar-zoom-label">
              <span>Zoom: {zoom.toFixed(2)}×</span>
              <input
                type="range"
                min={1}
                max={3}
                step={0.05}
                value={zoom}
                aria-label="Zoom photo"
                data-testid="avatar-crop-zoom"
                onChange={(e) => handleZoomChange(Number(e.target.value))}
              />
            </label>

            <div className="avatar-nudge-row" role="group" aria-label="Position photo controls">
              <button
                type="button"
                className="secondary-button avatar-nudge-btn"
                aria-label="Zoom out"
                onClick={() => handleZoomChange(zoom - 0.15)}
              >
                −
              </button>
              <button
                type="button"
                className="secondary-button avatar-nudge-btn"
                aria-label="Zoom in"
                onClick={() => handleZoomChange(zoom + 0.15)}
              >
                +
              </button>
              <button
                type="button"
                className="secondary-button avatar-nudge-btn"
                aria-label="Pan left"
                data-testid="avatar-pan-left"
                onClick={() => applyClampedOffset(offsetX - 16, offsetY)}
              >
                ←
              </button>
              <button
                type="button"
                className="secondary-button avatar-nudge-btn"
                aria-label="Pan right"
                data-testid="avatar-pan-right"
                onClick={() => applyClampedOffset(offsetX + 16, offsetY)}
              >
                →
              </button>
              <button
                type="button"
                className="secondary-button avatar-nudge-btn"
                aria-label="Pan up"
                onClick={() => applyClampedOffset(offsetX, offsetY - 16)}
              >
                ↑
              </button>
              <button
                type="button"
                className="secondary-button avatar-nudge-btn"
                aria-label="Pan down"
                onClick={() => applyClampedOffset(offsetX, offsetY + 16)}
              >
                ↓
              </button>
              <button
                type="button"
                className="secondary-button avatar-nudge-btn"
                onClick={() => {
                  setZoom(1.15);
                  setOffsetX(0);
                  setOffsetY(0);
                }}
              >
                Reset
              </button>
            </div>

            <div className="avatar-crop-actions">
              <button
                type="button"
                className="primary-link"
                data-testid="avatar-crop-apply"
                onClick={handleApplyCrop}
              >
                Apply circular crop <span aria-hidden="true">✓</span>
              </button>
              {onCancel && (
                <button type="button" className="secondary-button" onClick={onCancel}>
                  Cancel
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <p className="group-hint">
          Select an image from your device to zoom, drag, and fit inside the live circular mask before saving.
        </p>
      )}
    </div>
  );
}
