import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export function DocxTemplateDialog({title,children,onClose,busy=false,wide=false}:{title:string;children:ReactNode;onClose:()=>void;busy?:boolean;wide?:boolean}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current!;el.showModal();return()=>el.close();},[]);
  return <dialog ref={ref} className={`docx-version-dialog${wide?" wide":""}`} onCancel={event=>{event.preventDefault();if(!busy)onClose();}}>
    <header><h3>{title}</h3><button type="button" aria-label="Close dialog" disabled={busy} onClick={onClose}><X size={18}/></button></header>{children}
  </dialog>;
}
