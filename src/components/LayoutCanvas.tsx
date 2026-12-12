import { useMemo, useRef, useState, type DragEvent } from "react";
import { Monitor } from "lucide-react";
import {
  cardOffset,
  cardSize,
  displayRectangle,
  dragToDesktopPosition,
  layoutBounds,
  layoutScale,
  overlapsAny,
  scaledSize,
} from "../lib/geometry";
import type { Display } from "../types";

type Props = {
  displays: Display[];
  selectedId: number;
  onSelect: (id: number) => void;
  onMove: (id: number, position: { x: number; y: number }) => void;
  onReject: (message: string) => void;
  disabled?: boolean;
};

/**
 * Drag-and-drop preview of the Windows desktop arrangement.
 *
 * Cards are drawn with the same relative geometry Windows uses, so moving a
 * card tells the user exactly where the display will land.
 */
export function LayoutCanvas({ displays, selectedId, onSelect, onMove, onReject, disabled = false }: Props) {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [draggingId, setDraggingId] = useState<number | null>(null);

  const bounds = useMemo(() => layoutBounds(displays), [displays]);
  const scale = useMemo(() => layoutScale(bounds), [bounds]);
  const layoutSize = useMemo(() => scaledSize(bounds, scale), [bounds, scale]);

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const dragged = displays.find((display) => display.id === draggingId);
    setDraggingId(null);
    if (!dragged || !canvasRef.current) {
      return;
    }

    const position = dragToDesktopPosition({
      clientX: event.clientX,
      clientY: event.clientY,
      canvasRect: canvasRef.current.getBoundingClientRect(),
      layoutSize,
      scale,
      bounds,
      display: dragged,
    });

    const others = displays
      .filter((display) => display.id !== dragged.id)
      .map(displayRectangle);
    if (overlapsAny(others, displayRectangle({ ...dragged, ...position }))) {
      onReject("位置无效：显示器不能互相重叠。");
      return;
    }
    onMove(dragged.id, position);
  };

  return (
    <div className="display-stage">
      <div
        className="display-canvas"
        ref={canvasRef}
        onDragOver={(event) => event.preventDefault()}
        onDrop={handleDrop}
      >
        {displays.map((display) => {
          const offset = cardOffset(display, bounds, scale);
          const card = cardSize(display, scale);
          const classes = ["monitor-card"];
          if (display.id === selectedId) classes.push("chosen");
          if (display.id === draggingId) classes.push("dragging");
          return (
            <button
              key={display.id}
              type="button"
              draggable={!disabled}
              onDragStart={() => {
                setDraggingId(display.id);
                onSelect(display.id);
              }}
              onDragEnd={() => setDraggingId(null)}
              onClick={() => onSelect(display.id)}
              className={classes.join(" ")}
              style={{
                left: `calc(50% - ${layoutSize.width / 2}px + ${offset.x}px)`,
                top: `calc(50% - ${layoutSize.height / 2}px + ${offset.y}px)`,
                width: `${card.width}px`,
                height: `${card.height}px`,
              }}
              title={`${display.model} · ${display.resolution} · ${display.refresh}`}
            >
              <div className="monitor-screen">
                <div className="screen-glow" />
                <Monitor size={30} />
                <strong>{display.id}</strong>
                <span>{display.primary ? "主显示器" : display.kind}</span>
                <small>{display.resolution}</small>
              </div>
              <div className="monitor-stand" />
            </button>
          );
        })}
      </div>
      <div className="stage-footer">
        <span>
          <i className="legend-dot primary-legend" />
          主显示器
        </span>
        <span>
          <i className="legend-dot" />
          扩展显示器
        </span>
        <span className="stage-resolution">桌面坐标 · {displays.length} 台设备</span>
      </div>
    </div>
  );
}
