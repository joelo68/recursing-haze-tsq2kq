// src/components/TherapistTargetView.jsx
import React, { useState, useContext, useEffect, useMemo } from "react";
import { Save, DollarSign, Target, MapPin, Store, User } from "lucide-react";
import { doc, setDoc, writeBatch, serverTimestamp } from "firebase/firestore";
import { db, appId } from "../config/firebase";
import { AppContext } from "../AppContext";
import { sortManagerNames, sortStoreNames, sortTherapistsByStoreThenName, sortManagersByOrgOrder, sortStoresByOrgOrder, normalizeStoreCoreName } from "../utils/helpers";
import { ViewWrapper, Card, AsyncActionButton } from "./SharedUI";
import { calendarYearOptions } from "../utils/calendarRollover.js";

const TherapistTargetView = () => {
  const {
    showToast,
    therapists,
    therapistTargets, therapistTargetsLoad, selectedYear, setSelectedYear,
    userRole,
    currentUser,
    managers, managerOrder, // 引入區域資料
    // ★★★ 1. 引入動態路徑與品牌資訊 ★★★
    getCollectionPath,
    currentBrand
  } = useContext(AppContext);

  const tTargetYear = String(selectedYear);
  const targetReady = therapistTargetsLoad?.brandId === currentBrand?.id && therapistTargetsLoad?.year === tTargetYear && therapistTargetsLoad?.status === "ready";
  
  // 三層篩選狀態
  const [selectedRegion, setSelectedRegion] = useState("");
  const [selectedStore, setSelectedStore] = useState("");
  const [tTargetTherapist, setTTargetTherapist] = useState("");
  
  const [tLocalTargets, setTLocalTargets] = useState({});
  const [loadedTarget, setLoadedTarget] = useState({ key: "", source: null });
  const targetKey = tTargetTherapist ? `${currentBrand?.id}|${tTargetTherapist}_${tTargetYear}` : "";
  const targetSource = tTargetTherapist ? therapistTargets[`${tTargetTherapist}_${tTargetYear}`] || null : null;
  const targetEditable = targetReady && !!targetKey && loadedTarget.key === targetKey && loadedTarget.source === targetSource;

  // ★★★ 2. 定義品牌前綴 (與 Dashboard/TargetView 一致，確保穩健) ★★★
  const brandPrefix = useMemo(() => {
    let name = "CYJ";
    if (currentBrand) {
      const id = typeof currentBrand === 'string' ? currentBrand : (currentBrand.id || "CYJ");
      const normalizedId = id.toLowerCase();
      
      if (normalizedId.includes("anniu") || normalizedId.includes("anew")) {
        name = "安妞";
      } else if (normalizedId.includes("yibo")) {
        name = "伊啵";
      } else {
        name = "CYJ";
      }
    }
    return name;
  }, [currentBrand]);

  // 1. 初始化權限與預設值
  useEffect(() => {
    // 切換品牌時重置
    setSelectedRegion("");
    setSelectedStore("");
    setTTargetTherapist("");

    // 輔助函式：清理店名 (使用正規表達式移除所有可能前綴)
    const cleanStoreName = (name) => {
      if (!name) return "";
      return name.replace(/CYJ|安妞|伊啵|Anew|Yibo|店/gi, "").trim();
    };

    if (userRole === 'therapist' && currentUser) {
      // 管理師：全部鎖定，直接選自己
      const rawStoreName = currentUser.storeName || currentUser.store || "";
      const cleanName = cleanStoreName(rawStoreName);
      
      const myRegion = Object.keys(managers).find(mgr => managers[mgr].includes(cleanName));
      if (myRegion) setSelectedRegion(myRegion);
      
      // 設定店名 (使用清洗後的核心店名，以匹配 availableStores)
      setSelectedStore(cleanName || currentUser.store); 
      setTTargetTherapist(currentUser.id);
    } 
    else if (userRole === 'store' && currentUser) {
      // 店長：鎖定區域，限制店家
      const myStores = currentUser.stores || [currentUser.storeName];
      if (myStores.length > 0) {
        const firstRawName = myStores[0];
        const cleanFirst = cleanStoreName(firstRawName);

        const myRegion = Object.keys(managers).find(mgr => managers[mgr].includes(cleanFirst));
        if (myRegion) setSelectedRegion(myRegion);
        
        if (myStores.length === 1) {
             setSelectedStore(cleanFirst); 
        }
      }
    }
    else if (userRole === 'manager' && currentUser) {
      // 區長：鎖定區域為自己
      setSelectedRegion(currentUser.name);
    }
  }, [userRole, currentUser, managers, managerOrder, brandPrefix, currentBrand]);

  // 2. 計算可用的店家列表 (依據區域)
  const availableStores = useMemo(() => {
    if (!selectedRegion) return [];
    
    const regionStores = managers[selectedRegion] || [];
    
    // 如果是店長，只能看自己管轄的店
    if (userRole === 'store' && currentUser) {
      const myStoresRaw = (currentUser.stores || [currentUser.storeName]);
      const myStoresClean = myStoresRaw.map(s => s.replace(/CYJ|安妞|伊啵|Anew|Yibo|店/gi, "").trim());
      return regionStores.filter(s => myStoresClean.includes(s));
    }
    
    return sortStoresByOrgOrder(managers, regionStores, brandPrefix, managerOrder);
  }, [selectedRegion, managers, managerOrder, userRole, currentUser]);

  // 3. 計算可用的管理師列表 (依據店家)
  const availableTherapists = useMemo(() => {
    if (!selectedStore) return [];

    const selectedStoreCore = normalizeStoreCoreName(selectedStore);

    // 管師帳號新增資料目前會寫入 status: "在職"、isActive: true、isResigned: false。
    // 這裡不能只判斷 status === "active"，否則新建立的在職管理師會被排除。
    const list = (therapists || []).filter((t) => {
      const therapistStoreCore = normalizeStoreCoreName(t?.store || t?.storeName || "");
      const isArchived =
        t?.isResigned === true ||
        t?.resigned === true ||
        t?.status === "resigned" ||
        t?.status === "離職" ||
        t?.status === "封存" ||
        t?.isActive === false;

      return !isArchived && therapistStoreCore === selectedStoreCore;
    });

    return sortTherapistsByStoreThenName(list, managers, brandPrefix, managerOrder);
  }, [selectedStore, therapists, managers, brandPrefix, managerOrder]);

  // 4. 讀取目標資料
  useEffect(() => {
    if (tTargetTherapist && tTargetYear && targetReady) {
      const docId = `${tTargetTherapist}_${tTargetYear}`;
      // 這裡依賴 AppContext 自動載入的 therapistTargets
      const data = therapistTargets[docId] || null;
      setTLocalTargets(data?.monthlyTargets || {});
      setLoadedTarget({ key: targetKey, source: data });
    } else {
      setTLocalTargets({});
      setLoadedTarget({ key: "", source: null });
    }
  }, [tTargetTherapist, tTargetYear, therapistTargets, targetReady, targetKey]);

  // 5. 儲存處理 (修正寫入路徑)
  const handleSaveTherapistTargets = async () => {
    if (!tTargetTherapist) return showToast("請選擇管理師", "error");
    if (!targetEditable) return showToast("年度目標尚未載入完成，請稍後再試", "error");
    try {
      const docId = `${tTargetTherapist}_${tTargetYear}`;
      
      // ★★★ 3. 使用動態路徑 getCollectionPath ★★★
      const batch = writeBatch(db);
      batch.set(doc(getCollectionPath("therapist_targets"), docId), {
        therapistId: tTargetTherapist,
        year: tTargetYear,
        monthlyTargets: tLocalTargets,
        updatedAt: serverTimestamp()
      }, { merge: true });

      Object.entries(tLocalTargets || {}).forEach(([monthKey, value]) => {
        const monthNumber = Number(monthKey);
        if (!monthNumber || monthNumber < 1 || monthNumber > 12) return;
        batch.set(doc(getCollectionPath("recalc_queue")), {
          status: "pending",
          affectedYearMonth: `${tTargetYear}-${String(monthNumber).padStart(2, "0")}`,
          sourceType: "therapist_targets",
          sourceId: docId,
          therapistId: tTargetTherapist,
          therapistName: availableTherapists.find((t) => t.id === tTargetTherapist)?.name || "",
          storeName: selectedStore,
          reason: "therapist_target_updated",
          createdAt: serverTimestamp(),
          createdAtText: new Date().toISOString(),
          createdBy: currentUser?.name || "unknown",
          createdByRole: userRole || "unknown",
        });
      });

      await batch.commit();
      
      showToast("目標已儲存", "success");
    } catch (e) {
      console.error(e);
      showToast("儲存失敗", "error");
    }
  };

  return (
    <ViewWrapper>
      <Card title="管理師年度目標設定" subtitle="預先設定每月的個人業績目標">
        <div className="space-y-6">
          {/* 三層篩選器 */}
          <div className="flex flex-col md:flex-row gap-4 items-end bg-stone-50 p-4 rounded-xl border border-stone-200">
            
            {/* 1. 區域選擇 */}
            <div className="flex-1 w-full">
              <label className="block text-xs font-bold text-stone-400 mb-1 flex items-center gap-1">
                <MapPin size={12}/> 區域 (區長)
              </label>
              <select 
                value={selectedRegion} 
                onChange={(e) => { 
                  setSelectedRegion(e.target.value); 
                  setSelectedStore(""); 
                  setTTargetTherapist(""); 
                }}
                disabled={userRole === 'manager' || userRole === 'therapist' || (userRole === 'store' && selectedRegion !== "")}
                className="w-full px-4 py-2 border-2 border-stone-200 rounded-xl outline-none focus:border-amber-400 font-bold bg-white disabled:bg-stone-100 disabled:text-stone-500"
              >
                <option value="">請選擇區域...</option>
                {sortManagersByOrgOrder(managers, null, managerOrder).map(mgr => (
                  <option key={mgr} value={mgr}>{mgr}區</option>
                ))}
              </select>
            </div>

            {/* 2. 店家選擇 */}
            <div className="flex-1 w-full">
              <label className="block text-xs font-bold text-stone-400 mb-1 flex items-center gap-1">
                <Store size={12}/> 店家
              </label>
              <select 
                value={selectedStore} 
                onChange={(e) => { 
                  setSelectedStore(e.target.value); 
                  setTTargetTherapist(""); 
                }} 
                disabled={!selectedRegion || userRole === 'therapist'}
                className="w-full px-4 py-2 border-2 border-stone-200 rounded-xl outline-none focus:border-amber-400 font-bold bg-white disabled:bg-stone-100 disabled:text-stone-500"
              >
                <option value="">請選擇店家...</option>
                {availableStores.map(store => (
                  // 顯示時加上當前品牌前綴 (如 "安妞中山店")，但 value 保持核心簡稱
                  <option key={store} value={store}>{brandPrefix}{store}店</option>
                ))}
              </select>
            </div>

            {/* 3. 管理師選擇 */}
            <div className="flex-1 w-full">
              <label className="block text-xs font-bold text-stone-400 mb-1 flex items-center gap-1">
                <User size={12}/> 管理師
              </label>
              <select 
                value={tTargetTherapist} 
                onChange={(e) => setTTargetTherapist(e.target.value)} 
                disabled={!selectedStore || userRole === 'therapist'}
                className="w-full px-4 py-2 border-2 border-stone-200 rounded-xl outline-none focus:border-amber-400 font-bold bg-white disabled:bg-stone-100 disabled:text-stone-500"
              >
                <option value="">請選擇管理師...</option>
                {availableTherapists.map(t => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>

            {/* 年度選擇 */}
            <div className="w-full md:w-32">
              <label className="block text-xs font-bold text-stone-400 mb-1">年度</label>
              <select 
                value={tTargetYear} 
                onChange={(e) => setSelectedYear(e.target.value)}
                className="w-full px-4 py-2 border-2 border-stone-200 rounded-xl outline-none focus:border-amber-400 font-bold bg-white"
              >
                {calendarYearOptions().map(y => <option key={y} value={y}>{y}年</option>)}
              </select>
            </div>
          </div>

          <div className="flex justify-end">
             <AsyncActionButton onClick={handleSaveTherapistTargets} disabled={!targetEditable} className="w-full md:w-auto bg-stone-800 text-white px-8 py-3 rounded-xl font-bold hover:bg-stone-700 shadow-sm flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed transition-all active:scale-95" loadingText="儲存中…">
              <Save size={18}/> 儲存設定
            </AsyncActionButton>
          </div>

          {tTargetTherapist && !targetEditable ? (
            <div className="py-12 text-center text-stone-500">{therapistTargetsLoad?.status === "error" || therapistTargetsLoad?.status === "offline" ? "年度目標載入失敗，請重新進入頁面再試。" : "正在載入所選年度目標…"}</div>
          ) : tTargetTherapist ? (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 animate-in slide-in-from-top-2">
              {Array.from({length: 12}, (_, i) => i + 1).map(m => (
                <div key={m} className="bg-stone-50 p-4 rounded-xl border border-stone-200">
                  <div className="text-xs font-bold text-stone-400 mb-2 uppercase">{m} 月目標</div>
                  <div className="relative">
                    <DollarSign size={14} className="absolute left-3 top-3 text-stone-400"/>
                    <input 
                      type="number" 
                      value={tLocalTargets[m] || ""} 
                      onChange={(e) => setTLocalTargets({...tLocalTargets, [m]: e.target.value})}
                      placeholder="0"
                      className="w-full pl-8 pr-3 py-2 border border-stone-200 rounded-lg font-mono font-bold text-stone-700 focus:border-amber-400 outline-none transition-colors focus:bg-white"
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-20 text-center text-stone-400 border-2 border-dashed border-stone-100 rounded-2xl flex flex-col items-center justify-center gap-4">
              <div className="w-16 h-16 bg-stone-50 rounded-full flex items-center justify-center">
                 <Target size={32} className="opacity-20"/>
              </div>
              <p>請依序選擇 區域 &gt; 店家 &gt; 管理師 以載入資料</p>
            </div>
          )}
        </div>
      </Card>
    </ViewWrapper>
  );
};

export default TherapistTargetView;