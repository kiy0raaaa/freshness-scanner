// src/components/Modal.jsx
// Dialog sederhana bergaya janganBasi! (memakai kelas .modal-* dari index.css).

import Icon from "./Icon";

export default function Modal({ title, children, onClose }) {
  return (
    <div className="modal-scrim" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button type="button" aria-label="Tutup" className="btn" onClick={onClose}>
            <Icon name="x" className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
