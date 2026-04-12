import React, { useState, useRef } from 'react';
import { 
  Calculator, Settings, MessageSquareText, FileSpreadsheet, 
  Send, Sparkles, Server, ArrowRight, Table as TableIcon,
  HardHat, Wrench, ShieldCheck, ChevronRight, CheckCircle2,
  Paperclip, Combine, PackageOpen, Layers, BarChart4, Loader2, UploadCloud
} from 'lucide-react';

// === 金昌移动分公司模板 刚性计价参数 ===
interface ConfigRules {
  techLaborPrice: number;    // 技工单价（元/工日）
  genLaborPrice: number;     // 普工单价
  
  // 表四规则
  equipTransportRate: number; // 设备运距费率
  matTransportRate: number;   // 材料运距费率
  insuranceRate: number;      // 运保费率
  equipStoreRate: number;     // 采保费率 - 设备
  lineStoreRate: number;      // 采保费率 - 线路材料
  pipeStoreRate: number;      // 采保费率 - 管道副材

  // 表二规则
  nightWorkRate: number;      // 夜间施工 (基数:人工费)
  tempFacilityRate: number;   // 临设费 (基数:建安基准)
  enterpriseMgmtRate: number; // 企业管理费 (27.4%)
  socialSecurityRate: number; // 社会保障费 (28.5%)
  housingFundRate: number;    // 公积金 (4.19%)
  injuryInsuranceRate: number;// 意外伤害险 (1%)
  profitRate: number;         // 利润率 (基数:人工费，设10%等)
  vatRate: number;            // 销项税额 (9%)

  // 表五/表一规则
  supervisionRate: number;    // 监理费折算率
  designRate: number;         // 设计费折算率
  safetyRate: number;         // 安全生产费 (约1.5%)
  auditRate: number;          // 审计费 (约0.5%)
  unforeseenRate: number;     // 预备费 (3%)
}

// === 模拟微型 451 定额词典 ===
const QUOTA_DB: Record<string, {name: string, type: 'equip' | 'mat' | 'reused', cat: '需安设备'|'主材'|'利旧', unit: string, price: number, tRate: number, gRate: number}> = {
  'TSD3-077': { name: '安装分体式机房空调', type: 'equip', cat: '需安设备', unit: '台', price: 30000, tRate: 3.44, gRate: 0 },
  'TSD1-048': { name: '安装列头柜系统', type: 'equip', cat: '需安设备', unit: '台', price: 8000, tRate: 3.0, gRate: 0 },
  'TXL1-002': { name: '室外阻燃电源电缆(3*10)', type: 'mat', cat: '主材', unit: '百米', price: 1500, tRate: 2.1, gRate: 0.5 },
  'TXL2-021': { name: '敷设光缆(管道)', type: 'mat', cat: '主材', unit: '百米', price: 600, tRate: 4.5, gRate: 1.0 },
  'VENDOR-01': { name: '防静电地坪涂装金刚砂', type: 'mat', cat: '主材', unit: '平方米', price: 120, tRate: 0.5, gRate: 0.2 },
  'VENDOR-02': { name: '定制屏蔽机柜 42U', type: 'equip', cat: '需安设备', unit: '面', price: 5400, tRate: 2.5, gRate: 0.5 }
};

interface NLUItem {
  id: string;
  qty: number;
}

export default function TelecomBudgetEngine() {
  const [showSettings, setShowSettings] = useState(false);
  const [activeTab, setActiveTab] = useState<'t1'|'t2'|'t3'|'t4'|'t5'>('t1');
  const [isThinking, setIsThinking] = useState(false);
  const [inputVal, setInputVal] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  
  const [chatHistory, setChatHistory] = useState([
    { id: '1', type: 'ai', text: '451 定额核心引擎已就绪。\n您可以发送文字需求（如“2台空调，300米电缆”），也可以点击下方按钮上传【厂家非标报价表格Excel】，AI中心将自动漂洗并提取物理硬件录入表四/表五进行流转。' }
  ]);

  // 项目工程量清单(动态)
  const [projectItems, setProjectItems] = useState<NLUItem[]>([]);

  const [rules, setRules] = useState<ConfigRules>({
    techLaborPrice: 114, genLaborPrice: 61,
    equipTransportRate: 0.015, matTransportRate: 0.02, insuranceRate: 0.001,
    equipStoreRate: 0.01, lineStoreRate: 0.011, pipeStoreRate: 0.03,
    nightWorkRate: 0.021, tempFacilityRate: 0.038,
    enterpriseMgmtRate: 0.274, socialSecurityRate: 0.285, housingFundRate: 0.0419, injuryInsuranceRate: 0.01,
    profitRate: 0.35, vatRate: 0.09, supervisionRate: 0.025, designRate: 0.045, safetyRate: 0.015, auditRate: 0.005, unforeseenRate: 0.03
  });

  // ========== 核心管线算力 ==========

  // 表3：甲/乙/丙 (人工、机械、仪表)
  const calcT3 = () => {
    let tDays = 0, gDays = 0;
    const detail = projectItems.map(item => {
      const db = QUOTA_DB[item.id];
      const factor = (db.unit === '百米' || db.unit === '百个') ? item.qty / 100 : item.qty;
      tDays += db.tRate * factor;
      gDays += db.gRate * factor;
      return { ...db, id: item.id, qty: item.qty, factor, tCost: db.tRate * factor, gCost: db.gRate * factor };
    });
    return { detail, tDays, gDays };
  };

  // 表4：甲(设备)、乙(主材)、甲(利旧)
  const calcT4 = () => {
    let equipCost = 0;
    let matCost = 0;
    const detail = projectItems.map(item => {
      const db = QUOTA_DB[item.id];
      const basePrice = db.price * item.qty;
      const transRate = db.type === 'equip' ? rules.equipTransportRate : rules.matTransportRate;
      
      let storeRate = 0;
      if (db.cat === '需安设备') storeRate = rules.equipStoreRate;
      if (db.cat === '主材') storeRate = rules.lineStoreRate;
      // 利旧如果产生费用，另算，暂计为0
      if (db.cat === '利旧') storeRate = 0;
      
      const transFee = basePrice * transRate;
      const insFee = basePrice * rules.insuranceRate;
      const storeFee = (basePrice + transFee + insFee) * storeRate;
      const budgetPrice = basePrice + transFee + insFee + storeFee;
      
      if (db.type === 'equip') equipCost += budgetPrice;
      if (db.type === 'mat') matCost += budgetPrice;

      return { ...db, id: item.id, qty: item.qty, basePrice, transRate, storeRate, budgetPrice };
    });
    return { detail, equipCost, matCost };
  };

  // 表2：建安费
  const calcT2 = () => {
    const t3 = calcT3();
    const t4 = calcT4();
    
    // 1. 人工费合计源列表3甲
    const laborTech = t3.tDays * rules.techLaborPrice;
    const laborGen = t3.gDays * rules.genLaborPrice;
    const laborTotal = laborTech + laborGen;

    // 2. 直接工程费基石 = 人工费(表3甲) + 主材费(表4乙) + 机械仪表费(表3乙/丙)
    const directEngFee = laborTotal + t4.matCost;

    // 3. 措施费
    const measureNight = laborTotal * rules.nightWorkRate; 
    const measureTemp = directEngFee * rules.tempFacilityRate; 
    const measureTotal = measureNight + measureTemp;

    const directFeeTotal = directEngFee + measureTotal;

    // 4. 间接费
    const mgmt = laborTotal * rules.enterpriseMgmtRate;
    const social = laborTotal * rules.socialSecurityRate;
    const house = laborTotal * rules.housingFundRate;
    const injury = laborTotal * rules.injuryInsuranceRate;
    const indirectTotal = mgmt + social + house + injury;

    // 5. 利润
    const profit = laborTotal * rules.profitRate;

    // 6. 销项税金
    const pretax = directFeeTotal + indirectTotal + profit;
    const tax = pretax * rules.vatRate;
    const buildingTotal = pretax + tax;

    return { laborTotal, directEngFee, directFeeTotal, measureTotal, indirectTotal, profit, tax, buildingTotal, pretax };
  };

  // 表5：其他工程费
  const calcT5 = () => {
    const t2 = calcT2();
    const t4 = calcT4();
    // 取费基准为 建安款 + 表四设备
    const baseF = t2.buildingTotal + t4.equipCost;
    const designFee = baseF * rules.designRate; 
    const supervisionFee = baseF * rules.supervisionRate;
    const safetyFee = t2.buildingTotal * rules.safetyRate; // 假设安全费仅以建安为基准
    const auditFee = baseF * rules.auditRate;
    const otherTotal = designFee + supervisionFee + safetyFee + auditFee;
    return { baseF, designFee, supervisionFee, safetyFee, auditFee, otherTotal };
  };

  // 表1：汇总统表
  const calcT1 = () => {
    const t2 = calcT2();
    const t4 = calcT4();
    const t5 = calcT5();
    
    const part1 = t2.buildingTotal + t4.equipCost;
    const part2 = t5.otherTotal;
    const part3 = (part1 + part2) * rules.unforeseenRate;
    
    const grandTotal = part1 + part2 + part3;
    return { part1, build: t2.buildingTotal, equip: t4.equipCost, part2, part3, grandTotal };
  };

  const R = { t1: calcT1(), t2: calcT2(), t3: calcT3(), t4: calcT4(), t5: calcT5() };

  const handleSend = () => {
    if (!inputVal.trim()) return;
    const msg = inputVal;
    setChatHistory(prev => [...prev, { id: Date.now().toString(), type: 'user', text: msg }]);
    setInputVal('');
    setIsThinking(true);

    setTimeout(() => {
      let isMatch = false;
      const newItems: NLUItem[] = [...projectItems];
      
      if (msg.includes('空调')) { newItems.push({ id: 'TSD3-077', qty: msg.includes('4台') ? 4 : 2 }); isMatch = true; }
      if (msg.includes('柜')) { newItems.push({ id: 'TSD1-048', qty: msg.includes('4') ? 4 : 2 }); isMatch = true; }
      if (msg.includes('电缆')) { newItems.push({ id: 'TXL1-002', qty: 300 }); isMatch = true; }

      if (!isMatch) {
        setChatHistory(prev => [...prev, { id: Date.now().toString(), type: 'ai', text: '未检测到匹配的物资。请检查物料描述或重新下达指令。' }]);
      } else {
        setProjectItems(newItems);
        setChatHistory(prev => [...prev, { 
          id: Date.now().toString(), type: 'ai', 
          text: '✅ 意图解析：已提取主材/需安设备，打组归入表四甲/表四乙。\n已推算并驱动表三甲的工日计算、表五费用提成及表一汇票汇总。' 
        }]);
      }
      setIsThinking(false);
    }, 1200);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    setChatHistory(prev => [...prev, 
      { id: Date.now().toString(), type: 'user', text: `📎 上传了厂家报价单：[${file.name}]` },
      { id: (Date.now()+1).toString(), type: 'ai', text: '⏳ 收到非标报价单！大模型解析节点已挂接，正在剥离冗余商务字段与格式...' }
    ]);
    setIsThinking(true);

    // Mock an intricate extraction process
    setTimeout(() => {
      const newItems: NLUItem[] = [...projectItems, {id: 'VENDOR-01', qty: 200}, {id: 'VENDOR-02', qty: 3}];
      setProjectItems(newItems);
      setChatHistory(prev => [...prev, { 
        id: Date.now().toString(), type: 'ai', 
        text: '🔥 漂洗完毕！\n拦截提取到如下物资：\n1. [防静电地坪涂装金刚砂] 200/平 -> 定轨: 表4乙(主材)\n2. [定制屏蔽机柜 42U] 3/面 -> 定轨: 表4甲(需安设备)\n\n系统已重新分配运杂/采保权重参数并计算联动报表。' 
      }]);
      setIsThinking(false);
      setActiveTab('t4'); // Jump to show the magic
    }, 3000);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: '#F8FAFC', color: '#0F172A', fontFamily: '"Inter", "PingFang SC", sans-serif' }}>
      
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 32px', background: 'rgba(255,255,255,0.95)', borderBottom: '1px solid #E2E8F0', zIndex: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div style={{ padding: '10px', background: 'linear-gradient(135deg, #2563EB, #1D4ED8)', borderRadius: '14px', display: 'flex', boxShadow: '0 8px 16px rgba(37,99,235,0.3)' }}>
            <Combine size={24} color="#fff" strokeWidth={2.5}/>
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 800, color: '#0F172A', display: 'flex', alignItems: 'center', gap: 10 }}>
              451 通信建设概预算核心 
              <span style={{ fontSize: '12px', fontWeight: 700, color: '#2563EB', padding: '4px 10px', background: '#DBEAFE', borderRadius: '16px', border: '1px solid #BFDBFE' }}>基于 金昌分公司模型</span>
            </h1>
            <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#64748B', fontWeight: 500 }}>支持多源数据解析汇聚 • 全表格矩阵计算管线</p>
          </div>
        </div>
        <button onClick={() => setShowSettings(!showSettings)} style={{ padding: '10px 20px', borderRadius: '12px', border: '1px solid #CBD5E1', background: '#fff', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8 }}>
          <Settings size={18}/> 审计计价规程
        </button>
      </div>

      <div style={{ display: 'flex', flex: 1, overflow: 'hidden', padding: '24px', gap: '24px' }}>
        
        {/* === LEFT AI PARSER === */}
        <div style={{ width: '420px', background: '#fff', borderRadius: '20px', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)', border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: '20px', fontWeight: 800, borderBottom: '1px solid #F1F5F9', display: 'flex', alignItems: 'center', gap: 10, background: '#FAFAFA', borderTopLeftRadius: 20, borderTopRightRadius: 20 }}>
            <MessageSquareText size={20} color="#2563EB" /> 意图挂接与文件解析池
          </div>
          <div style={{ flex: 1, padding: '20px', overflowY: 'auto', background: '#F8FAFC', display: 'flex', flexDirection: 'column', gap: 16 }}>
            {chatHistory.map(msg => (
              <div key={msg.id} style={{ display: 'flex', flexDirection: msg.type === 'user' ? 'row-reverse' : 'row', gap: 12 }}>
                 <div style={{ width: 36, height: 36, borderRadius: 12, background: msg.type === 'user' ? '#1D4ED8' : '#fff', color: msg.type==='user'?'#fff':'#2563EB', display: 'flex', alignItems: 'center', justifyContent: 'center', border: msg.type==='ai'?'1px solid #E2E8F0':'none', flexShrink: 0 }}>
                    {msg.type === 'user' ? <HardHat size={18}/> : <Sparkles size={18}/>}
                 </div>
                 <div style={{ padding: '14px 18px', background: msg.type === 'user' ? '#2563EB' : '#fff', color: msg.type === 'user' ? '#fff' : '#1E293B', borderRadius: 16, border: msg.type==='ai'?'1px solid #E2E8F0':'none', fontSize: '13px', lineHeight: 1.6, boxShadow: msg.type==='ai'?'0 2px 4px rgba(0,0,0,0.02)':'0 4px 12px rgba(37,99,235,0.2)', whiteSpace: 'pre-wrap' }}>
                    {msg.text}
                 </div>
              </div>
            ))}
            {isThinking && (
              <div style={{ color: '#2563EB', fontSize: 13, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 10 }}>
                <Loader2 size={16} className="animate-spin" /> 大洋流汇算清洗节点工作站运行中...
              </div>
            )}
          </div>
          <div style={{ padding: '20px', borderTop: '1px solid #E2E8F0', background: '#fff', borderBottomLeftRadius: 20, borderBottomRightRadius: 20 }}>
             
             {/* Upload File Input - Hidden but triggered via Button */}
             <input type="file" ref={fileInputRef} onChange={handleFileUpload} accept=".xls,.xlsx,.csv" style={{display: 'none'}} />
             <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
               <button onClick={()=> fileInputRef.current?.click()} style={{ display:'flex', alignItems:'center', gap:6, padding:'6px 12px', borderRadius:8, border:'1px dashed #6366F1', background:'#EEF2FF', color:'#4F46E5', fontSize:13, fontWeight:600, cursor:'pointer' }}>
                 <UploadCloud size={16}/> 自动提取厂家非标报价表格 (.xls/.xlsx)
               </button>
             </div>

             <div style={{ display: 'flex', background: '#F1F5F9', borderRadius: 12, padding: 6, border: '1px solid #CBD5E1' }}>
                <input value={inputVal} onChange={e=>setInputVal(e.target.value)} onKeyDown={e=>e.key==='Enter'&&handleSend()} placeholder="输入清单需求如: 新增4台空调, 300米电缆" style={{ flex:1, border:'none', background:'transparent', outline:'none', padding: '0 12px', fontSize: 13 }} />
                <button onClick={handleSend} style={{ background: '#2563EB', border: 'none', width: 36, height: 36, borderRadius: 8, color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Send size={16}/></button>
             </div>
          </div>
        </div>

        {/* === RIGHT CORE ENGINE === */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: '#fff', borderRadius: '20px', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)', border: '1px solid #E2E8F0' }}>
          
          <div style={{ display: 'flex', padding: '16px 24px 0', borderBottom: '1px solid #E2E8F0', gap: 24, background: '#FAFAFA', borderTopLeftRadius: 20, borderTopRightRadius: 20 }}>
             {[
               { id: 't1', label: '表一 概预算大盘', icon: <BarChart4 size={16}/> },
               { id: 't2', label: '表二 建安费', icon: <Calculator size={16}/> },
               { id: 't3', label: '表三 人机仪量池', icon: <Wrench size={16}/> },
               { id: 't4', label: '表四 材料设备', icon: <PackageOpen size={16}/> },
               { id: 't5', label: '表五 独立费用', icon: <Layers size={16}/> }
             ].map(t => (
               <button key={t.id} onClick={()=>setActiveTab(t.id as any)} style={{ background: 'transparent', border: 'none', padding: '12px 4px 16px', color: activeTab === t.id ? '#2563EB' : '#64748B', fontWeight: activeTab === t.id ? 800 : 600, fontSize: 14, cursor: 'pointer', borderBottom: activeTab === t.id ? '3px solid #2563EB' : '3px solid transparent', display: 'flex', alignItems: 'center', gap: 8 }}>
                 {t.icon} {t.label}
               </button>
             ))}
          </div>

          <div style={{ flex: 1, padding: 32, overflowY: 'auto' }}>
            
            {/* ------------ 表一 ------------ */}
            {activeTab === 't1' && (
              <div className="table-zone">
                 <h2 style={{ fontSize: 20, fontWeight: 900, marginBottom: 24, display: 'flex', alignItems: 'center', gap: 10 }}><BarChart4 color="#2563EB"/> 表一：概预算总表</h2>
                 <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
                   <thead>
                     <tr style={{ background: '#F8FAFC', borderTop: '2px solid #E2E8F0', borderBottom: '2px solid #E2E8F0' }}>
                       <th style={{ padding: 16, textAlign: 'left' }}>序</th>
                       <th style={{ padding: 16, textAlign: 'left' }}>费用项</th>
                       <th style={{ padding: 16, textAlign: 'right' }}>建安子费 (含税)</th>
                       <th style={{ padding: 16, textAlign: 'right' }}>表4甲需安设备 (直出)</th>
                       <th style={{ padding: 16, textAlign: 'right' }}>金额核算汇总 (¥)</th>
                     </tr>
                   </thead>
                   <tbody>
                     <tr style={{ borderBottom: '1px solid #F1F5F9' }}>
                       <td style={{ padding: 16, fontWeight: 700 }}>1</td>
                       <td style={{ padding: 16, fontWeight: 700 }}>第一部分：工程费 <span style={{fontSize:11, color:'#94A3B8'}}>(表2与表4甲设备的交汇地)</span></td>
                       <td style={{ padding: 16, textAlign: 'right', color: '#10B981', fontWeight: 600 }}>{R.t1.build.toFixed(2)}</td>
                       <td style={{ padding: 16, textAlign: 'right', color: '#3B82F6', fontWeight: 600 }}>{R.t1.equip.toFixed(2)}</td>
                       <td style={{ padding: 16, textAlign: 'right', fontWeight: 800 }}>{R.t1.part1.toFixed(2)}</td>
                     </tr>
                     <tr style={{ borderBottom: '1px solid #F1F5F9' }}>
                       <td style={{ padding: 16, fontWeight: 700 }}>2</td>
                       <td style={{ padding: 16, fontWeight: 700 }}>第二部分：其他工程费 <span style={{fontSize:11, color:'#94A3B8'}}>(设计/监理/审计费)</span></td>
                       <td style={{ padding: 16, textAlign: 'right', color: '#94A3B8' }}>-</td>
                       <td style={{ padding: 16, textAlign: 'right', color: '#94A3B8' }}>-</td>
                       <td style={{ padding: 16, textAlign: 'right', fontWeight: 800 }}>{R.t1.part2.toFixed(2)}</td>
                     </tr>
                     <tr style={{ borderBottom: '1px solid #F1F5F9' }}>
                       <td style={{ padding: 16, fontWeight: 700 }}>3</td>
                       <td style={{ padding: 16, fontWeight: 700 }}>第三部分：预备费 <span style={{fontSize:11, color:'#94A3B8'}}>(3%)</span></td>
                       <td colSpan={2} style={{ padding: 16, textAlign: 'right' }}></td>
                       <td style={{ padding: 16, textAlign: 'right', fontWeight: 800, color: '#F59E0B' }}>+ {R.t1.part3.toFixed(2)}</td>
                     </tr>
                     <tr style={{ background: '#EFF6FF', borderBottom: '2px solid #2563EB' }}>
                       <td style={{ padding: 20, fontWeight: 900, color: '#1E3A8A' }} colSpan={2}>全流程总投资结算金额</td>
                       <td colSpan={3} style={{ padding: 20, textAlign: 'right', fontWeight: 900, fontSize: 24, color: '#1D4ED8' }}>¥ {R.t1.grandTotal.toFixed(2)}</td>
                     </tr>
                   </tbody>
                 </table>
              </div>
            )}

            {/* ------------ 表二 ------------ */}
            {activeTab === 't2' && (
              <div className="table-zone">
                 <h2 style={{ fontSize: 20, fontWeight: 900, marginBottom: 24, display: 'flex', alignItems: 'center', gap: 10 }}><Calculator color="#10B981"/> 表二：建安主表抽算器</h2>
                 <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                   <thead>
                     <tr style={{ background: '#F8FAFC', borderTop: '2px solid #E2E8F0', borderBottom: '2px solid #E2E8F0' }}>
                       <th style={{ padding: 12, textAlign: 'left' }}>规费科目</th>
                       <th style={{ padding: 12, textAlign: 'left' }}>审计依赖</th>
                       <th style={{ padding: 12, textAlign: 'right' }}>提成截留 (¥)</th>
                     </tr>
                   </thead>
                   <tbody>
                     <tr style={{ borderBottom: '1px solid #F1F5F9' }}>
                       <td style={{ padding: 12, fontWeight: 700 }}>人工费合计</td>
                       <td style={{ padding: 12, color: '#64748B' }}>表三甲工日</td>
                       <td style={{ padding: 12, textAlign: 'right', fontWeight: 700 }}>{R.t2.laborTotal.toFixed(2)}</td>
                     </tr>
                     <tr style={{ borderBottom: '1px solid #F1F5F9' }}>
                       <td style={{ padding: 12, fontWeight: 700 }}>直接工程费</td>
                       <td style={{ padding: 12, color: '#64748B' }}>人工费 + 表四乙(主材): ¥{R.t4.matCost.toFixed(2)}</td>
                       <td style={{ padding: 12, textAlign: 'right', fontWeight: 700 }}>{R.t2.directEngFee.toFixed(2)}</td>
                     </tr>
                     <tr style={{ borderBottom: '1px solid #F1F5F9', background: '#FAFAFA' }}>
                       <td style={{ padding: 12, fontWeight: 700 }}>间接社保费组合</td>
                       <td style={{ padding: 12, color: '#64748B' }}>
                          管保全金：锚定人工基数
                       </td>
                       <td style={{ padding: 12, textAlign: 'right', fontWeight: 700, color: '#EF4444' }}>+ {R.t2.indirectTotal.toFixed(2)}</td>
                     </tr>
                     <tr style={{ borderBottom: '1px solid #CBD5E1', background: '#FAFAFA' }}>
                       <td style={{ padding: 12, fontWeight: 700 }}>销项税金</td>
                       <td style={{ padding: 12, color: '#64748B' }}>统一增值税率 9.0%</td>
                       <td style={{ padding: 12, textAlign: 'right', fontWeight: 700, color: '#8B5CF6' }}>+ {R.t2.tax.toFixed(2)}</td>
                     </tr>
                     <tr style={{ background: '#ECFDF5' }}>
                       <td style={{ padding: 16, fontWeight: 900, color: '#065F46' }} colSpan={2}>结转施工标价：</td>
                       <td style={{ padding: 16, textAlign: 'right', fontWeight: 900, fontSize: 18, color: '#059669' }}>¥ {R.t2.buildingTotal.toFixed(2)}</td>
                     </tr>
                   </tbody>
                 </table>
              </div>
            )}

            {/* ------------ 表三 ------------ */}
            {activeTab === 't3' && (
              <div className="table-zone">
                <h2 style={{ fontSize: 20, fontWeight: 900, marginBottom: 24, display: 'flex', alignItems: 'center', gap: 10 }}><Wrench color="#F59E0B"/> 表三：工日中心区 (甲、乙、丙)</h2>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                   <thead>
                     <tr style={{ background: '#F8FAFC', borderTop: '2px solid #E2E8F0', borderBottom: '2px solid #E2E8F0' }}>
                       <th style={{ padding: 12, textAlign: 'left' }}>表三甲(识别编号)</th>
                       <th style={{ padding: 12, textAlign: 'left' }}>耗作名称</th>
                       <th style={{ padding: 12, textAlign: 'right' }}>产生技工工日</th>
                       <th style={{ padding: 12, textAlign: 'right' }}>产生普工工日</th>
                     </tr>
                   </thead>
                   <tbody>
                     {R.t3.detail.map(d => (
                        <tr key={d.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                          <td style={{ padding: 12, fontWeight: 700, color: '#3B82F6' }}>{d.id}</td>
                          <td style={{ padding: 12, fontWeight: 600 }}>{d.name}</td>
                          <td style={{ padding: 12, textAlign: 'right', fontWeight: 700 }}>{d.tCost.toFixed(2)}</td>
                          <td style={{ padding: 12, textAlign: 'right', fontWeight: 700, color: '#94A3B8' }}>{d.gCost.toFixed(2)}</td>
                        </tr>
                     ))}
                   </tbody>
                </table>
              </div>
            )}

            {/* ------------ 表四 ------------ */}
            {activeTab === 't4' && (
              <div className="table-zone">
                <h2 style={{ fontSize: 20, fontWeight: 900, marginBottom: 24, display: 'flex', alignItems: 'center', gap: 10 }}><PackageOpen color="#8B5CF6"/> 表4: 材料设备 (表4甲、表4乙)</h2>
                <div style={{ display: 'flex', gap: 16, marginBottom: 20 }}>
                   <div style={{ flex: 1, padding: 16, background: '#EEF2FF', borderRadius: 12, border: '1px solid #C7D2FE' }}>
                      <div style={{ fontSize: 12, color: '#4F46E5', fontWeight: 700, marginBottom: 8 }}>表4甲(需安设备) 总预算直投表一</div>
                      <div style={{ fontSize: 24, fontWeight: 900, color: '#3B82F6' }}>¥ {R.t4.equipCost.toFixed(2)}</div>
                   </div>
                   <div style={{ flex: 1, padding: 16, background: '#FDF4FF', borderRadius: 12, border: '1px solid #F5D0FE' }}>
                      <div style={{ fontSize: 12, color: '#C026D3', fontWeight: 700, marginBottom: 8 }}>表4乙(主材) 总预算下坠表二</div>
                      <div style={{ fontSize: 24, fontWeight: 900, color: '#D946EF' }}>¥ {R.t4.matCost.toFixed(2)}</div>
                   </div>
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                   <thead>
                     <tr style={{ background: '#F8FAFC', borderTop: '2px solid #E2E8F0', borderBottom: '2px solid #E2E8F0' }}>
                       <th style={{ padding: 12, textAlign: 'left' }}>资产名与数量</th>
                       <th style={{ padding: 12, textAlign: 'left' }}>类别鉴权栏</th>
                       <th style={{ padding: 12, textAlign: 'right' }}>硬件裸出厂价</th>
                       <th style={{ padding: 12, textAlign: 'right' }}>采保率</th>
                       <th style={{ padding: 12, textAlign: 'right' }}>计费总价</th>
                     </tr>
                   </thead>
                   <tbody>
                     {R.t4.detail.map((d, idx) => (
                        <tr key={idx} style={{ borderBottom: '1px solid #F1F5F9' }}>
                          <td style={{ padding: 12, fontWeight: 700, color: '#1E293B' }}>{d.name} <span style={{fontSize:11, color:'#94A3B8'}}>x{d.qty}{d.unit}</span></td>
                          <td style={{ padding: 12, fontSize: 12 }}><span style={{ padding: '4px 8px', background: d.cat === '需安设备' ? '#DBEAFE' : '#FAE8FF', color: d.cat === '需安设备' ? '#1D4ED8' : '#A21CAF', borderRadius: 6, fontWeight: 600 }}>{d.cat} / {d.cat === '需安设备' ? '越权直投' : '入主材仓'}</span></td>
                          <td style={{ padding: 12, textAlign: 'right', fontWeight: 600 }}>{d.basePrice.toFixed(2)}</td>
                          <td style={{ padding: 12, textAlign: 'right', color: '#64748B' }}>{(d.storeRate*100).toFixed(1)}%</td>
                          <td style={{ padding: 12, textAlign: 'right', fontWeight: 800 }}>{d.budgetPrice.toFixed(2)}</td>
                        </tr>
                     ))}
                   </tbody>
                </table>
              </div>
            )}

            {/* ------------ 表五 ------------ */}
            {activeTab === 't5' && (
              <div className="table-zone">
                <h2 style={{ fontSize: 20, fontWeight: 900, marginBottom: 24, display: 'flex', alignItems: 'center', gap: 10 }}><Layers color="#EC4899"/> 表五：设计与独立法定费用</h2>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                   <thead>
                     <tr style={{ background: '#F8FAFC', borderTop: '2px solid #E2E8F0', borderBottom: '2px solid #E2E8F0' }}>
                       <th style={{ padding: 16, textAlign: 'left' }}>立项事务</th>
                       <th style={{ padding: 16, textAlign: 'right' }}>折取比率 (查表常量)</th>
                       <th style={{ padding: 16, textAlign: 'right' }}>出项结算 (¥)</th>
                     </tr>
                   </thead>
                   <tbody>
                     <tr style={{ borderBottom: '1px solid #F1F5F9' }}>
                       <td style={{ padding: 16, fontWeight: 700 }}>工程勘察与设计费</td>
                       <td style={{ padding: 16, color: '#64748B', textAlign: 'right' }}>{rules.designRate * 100}%</td>
                       <td style={{ padding: 16, textAlign: 'right', fontWeight: 800 }}>{R.t5.designFee.toFixed(2)}</td>
                     </tr>
                     <tr style={{ borderBottom: '1px solid #F1F5F9' }}>
                       <td style={{ padding: 16, fontWeight: 700 }}>工程监理费</td>
                       <td style={{ padding: 16, color: '#64748B', textAlign: 'right' }}>{rules.supervisionRate * 100}%</td>
                       <td style={{ padding: 16, textAlign: 'right', fontWeight: 800 }}>{R.t5.supervisionFee.toFixed(2)}</td>
                     </tr>
                     <tr style={{ borderBottom: '1px solid #F1F5F9' }}>
                       <td style={{ padding: 16, fontWeight: 700 }}>安全生产费</td>
                       <td style={{ padding: 16, color: '#64748B', textAlign: 'right' }}>{rules.safetyRate * 100}%</td>
                       <td style={{ padding: 16, textAlign: 'right', fontWeight: 800 }}>{R.t5.safetyFee.toFixed(2)}</td>
                     </tr>
                     <tr style={{ borderBottom: '1px solid #F1F5F9' }}>
                       <td style={{ padding: 16, fontWeight: 700 }}>审计费</td>
                       <td style={{ padding: 16, color: '#64748B', textAlign: 'right' }}>{rules.auditRate * 100}%</td>
                       <td style={{ padding: 16, textAlign: 'right', fontWeight: 800 }}>{R.t5.auditFee.toFixed(2)}</td>
                     </tr>
                     <tr style={{ background: '#FAFAFA', borderBottom: '2px solid #E2E8F0' }}>
                       <td colSpan={2} style={{ padding: 16, fontWeight: 800, textAlign: 'right' }}>表五结汇统领:</td>
                       <td style={{ padding: 16, textAlign: 'right', fontWeight: 900, fontSize: 18, color: '#E11D48' }}>¥ {R.t5.otherTotal.toFixed(2)}</td>
                     </tr>
                   </tbody>
                </table>
              </div>
            )}
            <div style={{height: 100}}/>
          </div>
        </div>

      </div>
    </div>
  );
}
