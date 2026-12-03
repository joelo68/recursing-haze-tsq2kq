// src/components/SmartDatePicker.jsx
import React, { useState, useRef, useEffect } from "react";
import ReactDOM from "react-dom"; 
import { Calendar as CalendarIcon, X } from "lucide-react";
import SmartCalendar from "./SmartCalendar";

// ★ 新增 minDate 參數
const SmartDatePicker = ({ selectedDate, onDateSelect, stores, salesData, maxDate, minDate, align = "left", statusHiddenDates = [], disabled = false, allowClear = false, placeholder = "選擇日期", ariaLabel }) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef(null);
  const calendarRef = useRef(null);
  const [coords, setCoords] = useState({ top: 0, left: 0 });

  const measureCoords = () => {
    if (containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      setCoords({
        top: rect.bottom + window.scrollY + 2, 
        left: rect.left + window.scrollX,
      });
    }
  };

  const toggleCalendar = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;
    if (!isOpen) measureCoords();
    setIsOpen(!isOpen);
  };

  useEffect(() => {
    if (isOpen && window.innerWidth >= 768 && containerRef.current && calendarRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const calendarRect = calendarRef.current.getBoundingClientRect();
      const viewportWidth = window.innerWidth;
      let leftPos = rect.left + window.scrollX;

      if (rect.left + calendarRect.width > viewportWidth) {
         leftPos = viewportWidth - calendarRect.width - 12; 
         if (leftPos < 0) leftPos = 12; 
      }

      setCoords({ top: rect.bottom + window.scrollY + 2, left: leftPos });
    }
  }, [isOpen, selectedDate]); 

  useEffect(() => {
    if (disabled && isOpen) setIsOpen(false);
  }, [disabled, isOpen]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (window.innerWidth >= 768) { 
        if (containerRef.current && containerRef.current.contains(event.target)) return; 
        if (calendarRef.current && !calendarRef.current.contains(event.target)) setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen]);

  const DesktopCalendar = (
    <div ref={calendarRef} className="z-[9999] animate-in fade-in zoom-in-95 duration-200 absolute shadow-2xl rounded-2xl border border-stone-100 bg-white" style={{ top: `${coords.top}px`, left: `${coords.left}px` }}>
      <SmartCalendar 
        selectedDate={selectedDate}
        onDateSelect={(date) => { onDateSelect(date); setIsOpen(false); }}
        stores={stores} salesData={salesData} onClose={() => setIsOpen(false)}
        maxDate={maxDate} minDate={minDate}
              statusHiddenDates={statusHiddenDates} // ★ 傳遞給底層
      />
    </div>
  );

  const MobileCalendar = (
    <>
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[9998] animate-in fade-in duration-300" onClick={() => setIsOpen(false)}/>
      <div ref={calendarRef} className="z-[9999] animate-in fade-in zoom-in-95 duration-300 fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 flex justify-center items-center max-w-[95vw]">
         <div className="overflow-hidden rounded-3xl shadow-2xl bg-white w-fit">
            <SmartCalendar 
              selectedDate={selectedDate}
              onDateSelect={(date) => { onDateSelect(date); setIsOpen(false); }}
              stores={stores} salesData={salesData} onClose={() => setIsOpen(false)}
              maxDate={maxDate} minDate={minDate}
              statusHiddenDates={statusHiddenDates} // ★ 傳遞給底層
            />
         </div>
      </div>
    </>
  );

  return (
    <div className="relative w-full" ref={containerRef}>
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={ariaLabel}
          onClick={toggleCalendar}
          disabled={disabled}
          className="flex min-w-0 flex-1 items-center justify-between gap-3 rounded-lg border border-stone-200 bg-white px-3 py-2 text-stone-700 font-bold shadow-sm transition-colors hover:bg-stone-50 disabled:cursor-not-allowed disabled:bg-stone-50 disabled:text-stone-300 disabled:shadow-none"
        >
          <span className={`truncate text-sm ${selectedDate ? "" : "text-stone-400"}`}>{selectedDate || placeholder}</span>
          <CalendarIcon size={14} className="ml-auto shrink-0 text-stone-400" />
        </button>
        {allowClear && selectedDate && (
          <button
            type="button"
            disabled={disabled}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onDateSelect("");
              setIsOpen(false);
            }}
            className="shrink-0 rounded-lg border border-stone-200 bg-white p-2 text-stone-400 transition-colors hover:bg-stone-50 hover:text-stone-600 disabled:cursor-not-allowed disabled:opacity-40"
            title="清除日期"
            aria-label="清除日期"
          >
            <X size={14} />
          </button>
        )}
      </div>
      {isOpen && ReactDOM.createPortal(window.innerWidth < 768 ? MobileCalendar : DesktopCalendar, document.body)}
    </div>
  );
};

export default SmartDatePicker;