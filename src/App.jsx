import React, { useState, useRef, useEffect } from 'react';
import { Users, Calendar, Play, Plus, Trash2, BookOpen, Clock, AlertCircle, Settings, Upload, RefreshCw, CheckCircle, XCircle, Edit3, UserCheck, FileSpreadsheet, Sparkles, Send, Loader2, ArrowLeft, Menu, Save, Download, FileJson } from 'lucide-react';

// --- Configuración Global ---
const DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];
const TIME_SLOTS = [
  '07:20 - 08:00', '08:00 - 08:40', 
  '08:50 - 09:30', '09:30 - 10:10', 
  '10:30 - 11:10', '11:10 - 11:50',
  '12:00 - 12:40', '12:40 - 13:20'
];

const GROUPS = [
  '1º Año A', '1º Año B',
  '2º Año A', '2º Año B',
  '3º Año A', '3º Año B',
  '4º Año A', '4º Año B',
  '5º Año A', '5º Año B'
];

// --- Gemini API Configuration ---
const apiKey = ""; // The environment will provide the key

async function callGemini(prompt, systemInstruction) {
  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-09-2025:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          systemInstruction: { parts: [{ text: systemInstruction }] },
        }),
      }
    );

    if (!response.ok) throw new Error(`API Error: ${response.status}`);
    const data = await response.json();
    return data.candidates?.[0]?.content?.parts?.[0]?.text || "No pude generar una respuesta.";
  } catch (error) {
    console.error("Gemini API Error:", error);
    return "Hubo un error al conectar con la IA. Por favor intenta de nuevo.";
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState('data'); 
  const fileInputRef = useRef(null);
  const backupInputRef = useRef(null);
  
  // --- Estado de Datos con Inicialización Lazy (LocalStorage) ---
  const [teachers, setTeachers] = useState(() => {
    const saved = localStorage.getItem('school_teachers');
    return saved ? JSON.parse(saved) : [];
  });

  const [assignments, setAssignments] = useState(() => {
    const saved = localStorage.getItem('school_assignments');
    return saved ? JSON.parse(saved) : [];
  });

  const [schedule, setSchedule] = useState(() => {
    const saved = localStorage.getItem('school_schedule');
    return saved ? JSON.parse(saved) : {};
  });

  const [unassigned, setUnassigned] = useState([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [importStatus, setImportStatus] = useState(null);

  // --- Efecto de Guardado Automático ---
  useEffect(() => {
    localStorage.setItem('school_teachers', JSON.stringify(teachers));
    localStorage.setItem('school_assignments', JSON.stringify(assignments));
    localStorage.setItem('school_schedule', JSON.stringify(schedule));
  }, [teachers, assignments, schedule]);

  // --- Estado para Gestión Individual ---
  const [selectedTeacherId, setSelectedTeacherId] = useState(null);
  const [smartAvailInput, setSmartAvailInput] = useState('');
  const [isSmartAvailLoading, setIsSmartAvailLoading] = useState(false);

  // --- Estado AI Chat ---
  const [chatMessages, setChatMessages] = useState([
    { role: 'system', text: '¡Hola! Soy tu asistente escolar. Puedo analizar los horarios, redactar correos para docentes o sugerir mejoras. ¿En qué te ayudo?' }
  ]);
  const [chatInput, setChatInput] = useState('');
  const [isChatLoading, setIsChatLoading] = useState(false);

  // --- Formularios Temporales ---
  const [newAssign, setNewAssign] = useState({ teacherId: '', subject: '', group: GROUPS[0], hours: 2 });
  const [newTeacherName, setNewTeacherName] = useState('');

  // --- Helper para colores de botones ---
  const getTabClass = (tabName) => {
    const base = "px-3 py-2 rounded-md text-xs md:text-sm font-medium flex items-center gap-2 transition-all whitespace-nowrap";
    if (activeTab === tabName) return `${base} bg-white shadow text-indigo-600`;
    if (tabName === 'ai' && activeTab === 'ai') return `${base} bg-purple-600 text-white shadow-md`;
    if (tabName === 'ai') return `${base} text-gray-500 hover:text-purple-600`;
    return `${base} text-gray-500 hover:bg-gray-200`;
  };

  // --- Lógica de Gestión ---

  const addTeacher = () => {
    if (!newTeacherName.trim()) return;
    const newId = Date.now();
    setTeachers([...teachers, { id: newId, name: newTeacherName, availability: {} }]);
    setNewTeacherName('');
    setSelectedTeacherId(newId);
  };

  const deleteTeacher = (id) => {
    setTeachers(teachers.filter(t => t.id !== id));
    setAssignments(assignments.filter(a => a.teacherId !== id));
    if (selectedTeacherId === id) setSelectedTeacherId(null);
  };

  const toggleAvailability = (teacherId, dIndex, sIndex) => {
    const key = `${dIndex}-${sIndex}`;
    setTeachers(teachers.map(t => {
      if (t.id !== teacherId) return t;
      const newAvail = { ...t.availability };
      if (newAvail[key] === false) delete newAvail[key]; 
      else newAvail[key] = false;
      return { ...t, availability: newAvail };
    }));
  };

  // --- AI FEATURE 1: Smart Availability ---
  const handleSmartAvailability = async (teacherId) => {
    if (!smartAvailInput.trim()) return;
    setIsSmartAvailLoading(true);

    const systemPrompt = `
      You are a scheduling assistant. Your job is to translate natural language availability constraints into a list of specific grid slots that should be marked as UNAVAILABLE (blocked).
      
      The Grid:
      - Days: 0=Monday, 1=Tuesday, 2=Wednesday, 3=Thursday, 4=Friday.
      - Time Slots (Indices 0-7):
        0: 07:20 - 08:00
        1: 08:00 - 08:40
        2: 08:50 - 09:30
        3: 09:30 - 10:10
        4: 10:30 - 11:10
        5: 11:10 - 11:50
        6: 12:00 - 12:40
        7: 12:40 - 13:20

      Return ONLY a JSON object with a "blocked" array containing strings in format "dayIndex-slotIndex".
      Example Input: "No puedo los lunes a la mañana ni viernes despues de las 2pm"
      Example Output: { "blocked": ["0-0", "0-1", "0-2", "0-3", "4-6", "4-7"] }
      
      If the input is vague, make a best guess.
    `;

    const responseText = await callGemini(smartAvailInput, systemPrompt);
    
    try {
      // Clean markdown if present
      const jsonStr = responseText.replace(/```json/g, '').replace(/```/g, '').trim();
      const result = JSON.parse(jsonStr);
      
      if (result.blocked && Array.isArray(result.blocked)) {
        setTeachers(prev => prev.map(t => {
          if (t.id !== teacherId) return t;
          const newAvail = { ...t.availability };
          result.blocked.forEach(key => {
             newAvail[key] = false; // Set to unavailable
          });
          return { ...t, availability: newAvail };
        }));
        setSmartAvailInput('');
      }
    } catch (e) {
      console.error("Failed to parse AI response", e);
      alert("No entendí esa restricción. Intenta ser más específico.");
    }
    setIsSmartAvailLoading(false);
  };

  // --- AI FEATURE 2: Assistant Chat ---
  const handleSendMessage = async () => {
    if (!chatInput.trim()) return;
    
    const userMsg = { role: 'user', text: chatInput };
    setChatMessages(prev => [...prev, userMsg]);
    setChatInput('');
    setIsChatLoading(true);

    const contextData = {
      teachers: teachers.map(t => ({ name: t.name, id: t.id })),
      assignments: assignments.map(a => ({ subject: a.subject, group: a.group, hours: a.hours, teacherId: a.teacherId })),
      currentSchedule: schedule,
      conflicts: unassigned
    };

    const systemPrompt = `
      You are an intelligent assistant for a School Schedule Generator app.
      You have access to the current data (teachers, subjects, generated schedule) in JSON format.
      
      DATA CONTEXT:
      ${JSON.stringify(contextData)}

      Your capabilities:
      1. Analyze the schedule for fairness (who works too much/little).
      2. Identify conflicts.
      3. Draft polite emails to teachers sending them their specific schedule.
      4. Suggest improvements.
      
      Keep responses concise, helpful, and professional. 
      If drafting an email, use a proper format.
      The user is likely a school principal or administrator.
      Answer in Spanish.
    `;

    const aiResponseText = await callGemini(userMsg.text, systemPrompt);
    
    setChatMessages(prev => [...prev, { role: 'system', text: aiResponseText }]);
    setIsChatLoading(false);
  };

  const addAssignment = () => {
    if (!newAssign.teacherId || !newAssign.subject) return;
    const colors = ['bg-red-100 text-red-800 border-red-300', 'bg-indigo-100 text-indigo-800 border-indigo-300', 'bg-teal-100 text-teal-800 border-teal-300', 'bg-amber-100 text-amber-800 border-amber-300', 'bg-cyan-100 text-cyan-800 border-cyan-300'];
    const randomColor = colors[Math.floor(Math.random() * colors.length)];

    setAssignments([...assignments, {
      id: Date.now(),
      teacherId: parseInt(newAssign.teacherId),
      subject: newAssign.subject,
      group: newAssign.group,
      hours: parseInt(newAssign.hours),
      color: randomColor
    }]);
  };

  const removeAssignment = (id) => {
    setAssignments(assignments.filter(a => a.id !== id));
  };
  
  const clearAllData = () => {
    if (window.confirm('¿Estás seguro de borrar TODOS los datos actuales? Esta acción no se puede deshacer.')) {
      setTeachers([]);
      setAssignments([]);
      setSchedule({});
      setUnassigned([]);
      setImportStatus(null);
      setSelectedTeacherId(null);
      // LocalStorage se limpiará automáticamente gracias al useEffect
    }
  };

  // --- Importación / Exportación / Backup ---

  const downloadBackup = () => {
    const data = {
        teachers,
        assignments,
        schedule,
        date: new Date().toISOString()
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `horarios_backup_${new Date().toISOString().slice(0,10)}.json`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleBackupUpload = (event) => {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            const data = JSON.parse(e.target.result);
            if (data.teachers) setTeachers(data.teachers);
            if (data.assignments) setAssignments(data.assignments);
            if (data.schedule) setSchedule(data.schedule);
            setImportStatus({ type: 'success', message: 'Copia de seguridad restaurada exitosamente.' });
            setTimeout(() => setImportStatus(null), 3000);
        } catch (err) {
            setImportStatus({ type: 'error', message: 'Archivo de respaldo inválido.' });
        }
    };
    reader.readAsText(file);
    event.target.value = ''; 
  };

  const downloadIndividualTemplate = () => {
    const content = `Nombre Docente;Materia;Curso;Cantidad de Horas ;;;
Ejemplo: Juan Perez;Matemática;1º Año A;4;;;
;;;;;;
;;;;;;
;;;;;;
;;;;;;
Marcar x las horas disponibles (Dejar vacio si no puede);;;;;;
Horario;Lunes;Martes;Miércoles;Jueves;Viernes;;
1ª Hora (07:20);;;;;;
2ª Hora (08:00);;;;;;
3ª Hora (08:50);;;;;;
4ª Hora (09:30);;;;;;
5ª Hora (10:30);;;;;;
6ª Hora (11:10);;;;;;
7ª Hora (12:00);;;;;;
8ª Hora (12:40);;;;;;
`;
    
    const blob = new Blob(["\uFEFF" + content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'plantilla_individual_docente_v2.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const parseIndividualFile = (text, currentTeachers, currentAssignments) => {
    const rows = text.split('\n').map(r => r.trim());
    let teacherName = "";
    let newSubjects = [];
    let availabilityMap = {}; 
    let mode = 'header'; 
    let slotIndex = 0;
    let dayStartIndex = 0;
    
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!row) continue;
      const cols = row.split(';').map(c => c.trim());

      if (row.toLowerCase().includes('marcar x las horas disponibles')) {
        mode = 'availability_header';
        continue;
      }

      if (mode === 'header' || mode === 'assignments') {
        if (cols[0].toLowerCase().includes('nombre docente')) {
          mode = 'assignments';
          continue;
        }
        
        if (cols.length >= 4 && cols[1]) {
          if (!teacherName && cols[0]) teacherName = cols[0]; 
          
          const hours = parseInt(cols[3]);
          if (cols[1] && cols[2] && !isNaN(hours)) {
             newSubjects.push({
               subject: cols[1],
               group: cols[2],
               hours: hours
             });
          }
        }
      } else if (mode === 'availability_header') {
        const lunesIndex = cols.findIndex(c => c.toLowerCase().includes('lunes'));
        if (lunesIndex !== -1) {
          dayStartIndex = lunesIndex;
          mode = 'availability_grid';
        }
      } else if (mode === 'availability_grid') {
        if (slotIndex >= TIME_SLOTS.length) continue;
        for (let d = 0; d < 5; d++) {
          const colIndex = dayStartIndex + d;
          const val = (cols[colIndex] || "").toLowerCase();
          if (val !== 'x') {
            availabilityMap[`${d}-${slotIndex}`] = false; 
          }
        }
        slotIndex++;
      }
    }

    if (!teacherName) throw new Error("No se encontró el nombre del docente en el archivo.");

    let updatedTeachers = [...currentTeachers];
    let updatedAssignments = [...currentAssignments];
    let teacherIndex = updatedTeachers.findIndex(t => t.name.toLowerCase() === teacherName.toLowerCase());
    let teacherId;

    if (teacherIndex >= 0) {
      teacherId = updatedTeachers[teacherIndex].id;
      updatedTeachers[teacherIndex] = {
        ...updatedTeachers[teacherIndex],
        availability: availabilityMap 
      };
      updatedAssignments = updatedAssignments.filter(a => a.teacherId !== teacherId);
    } else {
      teacherId = Date.now();
      updatedTeachers.push({
        id: teacherId,
        name: teacherName,
        availability: availabilityMap
      });
    }

    const colors = ['bg-red-100 text-red-800 border-red-300', 'bg-indigo-100 text-indigo-800 border-indigo-300', 'bg-teal-100 text-teal-800 border-teal-300', 'bg-amber-100 text-amber-800 border-amber-300', 'bg-cyan-100 text-cyan-800 border-cyan-300'];
    
    newSubjects.forEach(sub => {
      updatedAssignments.push({
        id: Date.now() + Math.random(),
        teacherId: teacherId,
        subject: sub.subject,
        group: sub.group,
        hours: sub.hours,
        color: colors[Math.floor(Math.random() * colors.length)]
      });
    });

    return { updatedTeachers, updatedAssignments, teacherName };
  };

  const handleFileUpload = (event) => {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const text = e.target.result;
        const isIndividualTemplate = text.toLowerCase().includes('marcar x las horas disponibles');

        if (isIndividualTemplate) {
          const result = parseIndividualFile(text, teachers, assignments);
          setTeachers(result.updatedTeachers);
          setAssignments(result.updatedAssignments);
          setImportStatus({ type: 'success', message: `Se actualizó correctamente al docente: ${result.teacherName}` });
        } else {
          const rows = text.split('\n').slice(1);
          let newTeachers = [...teachers];
          let newAssignments = [...assignments];
          let importedCount = 0;

          rows.forEach(row => {
             if (!row.trim()) return;
             const cols = row.includes(';') ? row.split(';') : row.split(',');
             if (cols.length < 3) return;
             const name = cols[0].trim();
             const subject = cols[1].trim();
             const group = cols[2].trim();
             const hours = parseInt(cols[3] || "2");
             if (!name) return;

             let teacher = newTeachers.find(t => t.name.toLowerCase() === name.toLowerCase());
             if (!teacher) {
               teacher = { id: Date.now() + Math.random(), name: name, availability: {} };
               newTeachers.push(teacher);
             }
             newAssignments.push({
               id: Date.now() + Math.random(), teacherId: teacher.id, subject, group, hours,
               color: 'bg-indigo-100 text-indigo-800 border-indigo-300'
             });
             importedCount++;
          });
          setTeachers(newTeachers);
          setAssignments(newAssignments);
          setImportStatus({ type: 'success', message: `Se importaron ${importedCount} registros desde lista masiva.` });
        }
        setTimeout(() => {
          setImportStatus(null);
          setActiveTab('data');
        }, 2000);

      } catch (error) {
        console.error(error);
        setImportStatus({ type: 'error', message: 'Error al procesar. Verifica que sea un CSV válido.' });
      }
    };
    reader.readAsText(file);
    event.target.value = ''; 
  };

  // --- Generación (Algoritmo) ---
  const generateSchedule = () => {
    setIsGenerating(true);
    setSchedule({});
    setUnassigned([]);

    setTimeout(() => {
      const newSchedule = {}; 
      const failedAssignments = [];
      GROUPS.forEach(g => newSchedule[g] = {});
      const teacherBusyMap = {};
      const sortedAssignments = [...assignments].sort((a, b) => b.hours - a.hours);

      for (let assign of sortedAssignments) {
        const teacher = teachers.find(t => t.id === assign.teacherId);
        if (!teacher) {
            failedAssignments.push({ ...assign, remaining: assign.hours, reason: 'Docente no existe' });
            continue;
        }

        let hoursToAssign = assign.hours;
        
        for (let d = 0; d < DAYS.length && hoursToAssign > 0; d++) {
          for (let s = 0; s < TIME_SLOTS.length && hoursToAssign > 0; s++) {
            
            const wantDouble = hoursToAssign >= 2 && (s + 1 < TIME_SLOTS.length);
            
            if (wantDouble) {
              if (canPlace(assign, teacher, d, s, newSchedule, teacherBusyMap) && 
                  canPlace(assign, teacher, d, s + 1, newSchedule, teacherBusyMap)) {
                placeSlot(assign, teacher, d, s, newSchedule, teacherBusyMap);
                placeSlot(assign, teacher, d, s + 1, newSchedule, teacherBusyMap);
                hoursToAssign -= 2;
                s++; 
                continue; 
              }
            }

            if (canPlace(assign, teacher, d, s, newSchedule, teacherBusyMap)) {
              placeSlot(assign, teacher, d, s, newSchedule, teacherBusyMap);
              hoursToAssign -= 1;
            }
          }
        }

        if (hoursToAssign > 0) {
          failedAssignments.push({ ...assign, remaining: hoursToAssign });
        }
      }

      setSchedule(newSchedule);
      setUnassigned(failedAssignments);
      setIsGenerating(false);
      setActiveTab('results');
    }, 800);
  };

  const canPlace = (assign, teacher, d, s, currentSchedule, busyMap) => {
    const key = `${d}-${s}`;
    if (currentSchedule[assign.group]?.[key]) return false;
    if (teacher.availability[key] === false) return false;
    if (busyMap[`${teacher.id}-${key}`]) return false;
    return true;
  };

  const placeSlot = (assign, teacher, d, s, currentSchedule, busyMap) => {
    const key = `${d}-${s}`;
    currentSchedule[assign.group][key] = {
      subject: assign.subject,
      teacherName: teacher.name,
      color: assign.color,
      assignmentId: assign.id
    };
    busyMap[`${teacher.id}-${key}`] = true;
  };

  return (
    <div className="flex flex-col h-screen bg-gray-50 font-sans text-gray-800">
      
      {/* Header Responsivo */}
      <header className="bg-white border-b px-4 py-3 shadow-sm sticky top-0 z-30">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
                <div className="bg-indigo-600 text-white p-2 rounded-lg">
                    <Settings className="w-5 h-5" />
                </div>
                <div>
                    <h1 className="text-lg md:text-xl font-bold text-gray-800 leading-tight">Generador Escolar</h1>
                    <p className="text-xs text-gray-500 hidden md:block">Gestión Inteligente de Horarios</p>
                </div>
            </div>

            {/* Navegación Scrollable en Móvil */}
            <div className="flex bg-gray-100 p-1 rounded-lg overflow-x-auto no-scrollbar">
                <button onClick={() => setActiveTab('data')} className={getTabClass('data')}>
                    <UserCheck className="w-4 h-4" /> <span className="md:inline">Gestión</span>
                </button>
                <button onClick={() => setActiveTab('import')} className={getTabClass('import')}>
                    <Upload className="w-4 h-4" /> <span className="md:inline">Importar/Backup</span>
                </button>
                <button onClick={() => setActiveTab('results')} className={getTabClass('results')}>
                    <Calendar className="w-4 h-4" /> <span className="md:inline">Resultados</span>
                </button>
                <button onClick={() => setActiveTab('ai')} className={getTabClass('ai')}>
                    <Sparkles className="w-4 h-4" /> <span className="md:inline">IA</span>
                </button>
            </div>
        </div>
      </header>

      <main className="flex-1 overflow-hidden flex relative">
        
        {/* TAB: ASISTENTE IA */}
        {activeTab === 'ai' && (
          <div className="flex-1 bg-gray-50 flex flex-col h-full relative w-full">
            <div className="flex-1 overflow-y-auto p-4 pb-32 md:pb-24">
               <div className="max-w-3xl mx-auto space-y-4 md:space-y-6">
                  {chatMessages.map((msg, idx) => (
                    <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[90%] md:max-w-[80%] p-3 md:p-4 rounded-2xl shadow-sm ${msg.role === 'user' ? 'bg-indigo-600 text-white rounded-tr-none' : 'bg-white text-gray-800 border border-gray-200 rounded-tl-none'}`}>
                         {msg.role === 'system' && <div className="flex items-center gap-2 mb-1 text-purple-600 font-bold text-[10px] md:text-xs uppercase tracking-wider"><Sparkles className="w-3 h-3" /> Asistente Escolar</div>}
                         <div className="whitespace-pre-wrap text-sm leading-relaxed">{msg.text}</div>
                      </div>
                    </div>
                  ))}
                  {isChatLoading && (
                    <div className="flex justify-start">
                       <div className="bg-white p-4 rounded-2xl rounded-tl-none border border-gray-200 flex items-center gap-2 text-gray-500 text-sm">
                         <Loader2 className="w-4 h-4 animate-spin" /> Pensando...
                       </div>
                    </div>
                  )}
               </div>
            </div>

            <div className="absolute bottom-0 left-0 right-0 bg-white border-t p-3 md:p-4 shadow-lg z-10">
               <div className="max-w-3xl mx-auto flex gap-2">
                  <div className="flex-1 relative">
                     <input 
                       type="text" 
                       className="w-full border border-gray-300 rounded-xl pl-4 pr-12 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-purple-500"
                       placeholder="Escribe aquí..."
                       value={chatInput}
                       onChange={(e) => setChatInput(e.target.value)}
                       onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()}
                     />
                     <button 
                       onClick={handleSendMessage}
                       disabled={isChatLoading}
                       className="absolute right-2 top-2 bottom-2 bg-purple-600 text-white p-2 rounded-lg hover:bg-purple-700 disabled:opacity-50"
                     >
                       {isChatLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                     </button>
                  </div>
               </div>
               {/* Sugerencias con scroll horizontal para movil */}
               <div className="max-w-3xl mx-auto mt-2 flex gap-2 overflow-x-auto no-scrollbar pb-1">
                  <button onClick={() => setChatInput("Redacta un email para el Profesor Alejandro.")} className="whitespace-nowrap px-3 py-1 bg-purple-50 text-purple-700 rounded-full text-xs border border-purple-200 hover:bg-purple-100">📧 Email</button>
                  <button onClick={() => setChatInput("Analiza la carga horaria.")} className="whitespace-nowrap px-3 py-1 bg-purple-50 text-purple-700 rounded-full text-xs border border-purple-200 hover:bg-purple-100">⚖️ Analizar</button>
                  <button onClick={() => setChatInput("¿Qué conflictos hay?")} className="whitespace-nowrap px-3 py-1 bg-purple-50 text-purple-700 rounded-full text-xs border border-purple-200 hover:bg-purple-100">⚠️ Conflictos</button>
               </div>
            </div>
          </div>
        )}

        {/* TAB: IMPORTAR & BACKUP */}
        {activeTab === 'import' && (
          <div className="flex-1 p-4 md:p-8 bg-gray-50 flex flex-col items-center justify-start md:justify-center overflow-y-auto">
            <div className="bg-white p-6 md:p-8 rounded-xl shadow-lg max-w-3xl w-full border border-gray-200 text-center mb-6">
              <h2 className="text-xl md:text-2xl font-bold text-gray-800 mb-2">Importar Datos</h2>
              <p className="text-gray-500 mb-6 max-w-lg mx-auto text-sm">
                Carga la planilla individual o la lista completa.
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
                <div className="border-2 border-dashed border-gray-200 rounded-xl p-4 md:p-6 hover:border-indigo-300 hover:bg-indigo-50 transition-all">
                  <div className="bg-green-100 w-10 h-10 md:w-12 md:h-12 rounded-full flex items-center justify-center mb-4 text-green-600 mx-auto">
                    <FileSpreadsheet className="w-5 h-5 md:w-6 md:h-6" />
                  </div>
                  <h3 className="font-bold text-gray-700 mb-2 text-sm md:text-base">Descargar Plantilla</h3>
                  <button onClick={downloadIndividualTemplate} className="w-full py-2 bg-white border border-gray-300 rounded text-sm font-medium text-gray-700 hover:text-indigo-600">
                    Descargar .CSV
                  </button>
                </div>

                <div className="border-2 border-dashed border-gray-200 rounded-xl p-4 md:p-6 hover:border-indigo-300 hover:bg-indigo-50 transition-all relative">
                    <div className="bg-blue-100 w-10 h-10 md:w-12 md:h-12 rounded-full flex items-center justify-center mb-4 text-blue-600 mx-auto">
                     <Upload className="w-5 h-5 md:w-6 md:h-6" />
                   </div>
                    <h3 className="font-bold text-gray-700 mb-2 text-sm md:text-base">Subir CSV Docente</h3>
                  <input type="file" accept=".csv" ref={fileInputRef} onChange={handleFileUpload} className="hidden" />
                  <button onClick={() => fileInputRef.current.click()} className="w-full py-2 bg-indigo-600 text-white rounded text-sm font-medium hover:bg-indigo-700">
                    Seleccionar
                  </button>
                </div>
              </div>
            </div>

            {/* Sección de Backup */}
            <div className="bg-white p-6 md:p-8 rounded-xl shadow-lg max-w-3xl w-full border border-gray-200 text-center">
                <h2 className="text-lg md:text-xl font-bold text-gray-800 mb-2 flex items-center justify-center gap-2">
                    <Save className="w-5 h-5 text-orange-500" /> Respaldo de Datos (Backup)
                </h2>
                <p className="text-gray-500 mb-6 max-w-lg mx-auto text-xs md:text-sm">
                    Guarda todo tu trabajo en un archivo para no perderlo nunca, o restáuralo en otro dispositivo.
                </p>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
                    <button onClick={downloadBackup} className="flex items-center justify-center gap-2 py-3 bg-orange-50 border border-orange-200 rounded-lg text-orange-700 font-medium hover:bg-orange-100 transition-all">
                        <Download className="w-4 h-4" /> Descargar Copia de Seguridad
                    </button>
                    
                    <div className="relative">
                         <input type="file" accept=".json" ref={backupInputRef} onChange={handleBackupUpload} className="hidden" />
                        <button onClick={() => backupInputRef.current.click()} className="w-full flex items-center justify-center gap-2 py-3 bg-gray-50 border border-gray-200 rounded-lg text-gray-700 font-medium hover:bg-gray-100 transition-all">
                            <FileJson className="w-4 h-4" /> Restaurar Copia
                        </button>
                    </div>
                </div>
            </div>
              
            {importStatus && (
            <div className={`mt-4 p-3 rounded text-xs md:text-sm font-medium flex items-center gap-2 justify-center ${importStatus.type === 'success' ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>
                {importStatus.type === 'success' ? <CheckCircle className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                {importStatus.message}
            </div>
            )}

            <div className="mt-6 border-t pt-4 w-full text-center">
                <button onClick={clearAllData} className="text-gray-400 hover:text-red-500 text-xs flex items-center gap-1 mx-auto">
                  <RefreshCw className="w-3 h-3" /> Borrar TODO (Reiniciar aplicación)
                </button>
            </div>
          </div>
        )}

        {/* TAB: GESTIÓN DOCENTE (LÓGICA MASTER-DETAIL PARA MOVIL) */}
        {activeTab === 'data' && (
          <div className="flex-1 flex h-full relative overflow-hidden">
            
            {/* LISTA (Sidebar en Desktop, Full en Mobile si no hay seleccion) */}
            <div className={`
                w-full md:w-1/3 bg-white border-r border-gray-200 flex-col h-full z-10 absolute md:relative transition-transform duration-300
                ${selectedTeacherId ? '-translate-x-full md:translate-x-0' : 'translate-x-0'}
            `}>
              <div className="p-4 border-b border-gray-100 bg-gray-50">
                <h2 className="text-xs md:text-sm font-bold text-gray-500 uppercase tracking-wider mb-3">Directorio</h2>
                <div className="flex gap-2">
                  <input 
                    type="text" placeholder="Nuevo docente..." 
                    className="flex-1 border border-gray-300 rounded px-2 py-2 text-sm focus:outline-none focus:border-indigo-500"
                    value={newTeacherName} onChange={(e) => setNewTeacherName(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && addTeacher()}
                  />
                  <button onClick={addTeacher} className="bg-indigo-600 text-white px-3 rounded hover:bg-indigo-700">
                    <Plus className="w-5 h-5" />
                  </button>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto pb-20 md:pb-0">
                {teachers.length === 0 && (
                    <div className="p-8 text-center text-gray-400 text-sm">
                        <p>No hay docentes cargados.</p>
                        <p className="text-xs mt-2">Agrega uno arriba o importa datos.</p>
                    </div>
                )}
                {teachers.map(t => (
                  <div 
                    key={t.id} 
                    onClick={() => setSelectedTeacherId(t.id)}
                    className={`p-4 border-b border-gray-100 cursor-pointer hover:bg-gray-50 transition-colors flex justify-between items-center ${selectedTeacherId === t.id ? 'bg-indigo-50 border-l-4 border-l-indigo-500' : ''}`}
                  >
                    <div>
                      <p className="font-bold text-gray-800 text-sm">{t.name}</p>
                      <p className="text-xs text-gray-500">
                        {assignments.filter(a => a.teacherId === t.id).length} materias
                      </p>
                    </div>
                    <div className="md:hidden text-gray-300">
                         <ArrowLeft className="w-4 h-4 rotate-180" />
                    </div>
                    <div className="hidden md:block">
                        {selectedTeacherId === t.id && <Edit3 className="w-4 h-4 text-indigo-400" />}
                    </div>
                  </div>
                ))}
              </div>
              
              {/* Botón flotante GENERAR en Movil (solo visible en lista) */}
              <div className="absolute bottom-6 right-6 md:hidden z-50">
               <button
                 onClick={generateSchedule}
                 className="flex items-center justify-center w-14 h-14 rounded-full bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-xl"
               >
                 <Play className="w-6 h-6 fill-current ml-1" />
               </button>
              </div>
            </div>

            {/* DETALLE (Panel Principal en Desktop, Full en Mobile overlay) */}
            <div className={`
                w-full md:w-2/3 bg-gray-50 h-full flex flex-col overflow-hidden absolute md:relative transition-transform duration-300
                ${selectedTeacherId ? 'translate-x-0' : 'translate-x-full md:translate-x-0'}
            `}>
              {selectedTeacherId ? (
                (() => {
                  const teacher = teachers.find(t => t.id === selectedTeacherId);
                  if (!teacher) return null;
                  const teacherAssignments = assignments.filter(a => a.teacherId === teacher.id);

                  return (
                    <div className="flex-1 overflow-y-auto p-4 md:p-8 pb-24">
                      {/* Header Detalle con boton Volver en movil */}
                      <div className="flex justify-between items-start mb-6">
                        <div className="flex items-center gap-2">
                             <button 
                                onClick={() => setSelectedTeacherId(null)}
                                className="md:hidden p-2 -ml-2 mr-1 rounded-full hover:bg-gray-200 text-gray-600"
                             >
                                <ArrowLeft className="w-5 h-5" />
                             </button>
                             <div>
                                <h2 className="text-xl md:text-2xl font-bold text-gray-800 flex items-center gap-2">
                                    {teacher.name}
                                </h2>
                                <p className="text-xs md:text-sm text-gray-500">Configuración individual.</p>
                             </div>
                        </div>
                        <button onClick={() => deleteTeacher(teacher.id)} className="text-red-400 hover:text-red-600 p-2 hover:bg-red-50 rounded-full">
                          <Trash2 className="w-5 h-5" />
                        </button>
                      </div>

                      {/* Sección A: Materias */}
                      <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 md:p-6 mb-6">
                        <h3 className="font-bold text-gray-700 mb-4 flex items-center gap-2 text-sm md:text-base">
                          <BookOpen className="w-4 h-4 text-indigo-500" /> Materias a cargo
                        </h3>
                        
                        <div className="space-y-3 mb-4">
                          {teacherAssignments.map(a => (
                            <div key={a.id} className="flex items-center justify-between bg-gray-50 p-3 rounded border border-gray-100">
                              <div>
                                <span className="font-bold text-gray-800 text-sm">{a.subject}</span>
                                <span className="text-xs text-gray-500 ml-2">({a.group})</span>
                              </div>
                              <div className="flex items-center gap-3">
                                <span className="text-xs font-bold bg-indigo-100 text-indigo-700 px-2 py-1 rounded-full">{a.hours} hs</span>
                                <button onClick={() => removeAssignment(a.id)} className="text-gray-400 hover:text-red-500">
                                  <XCircle className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          ))}
                          {teacherAssignments.length === 0 && <p className="text-sm text-gray-400 italic">Sin materias asignadas aún.</p>}
                        </div>

                        <div className="flex flex-col md:flex-row gap-2 pt-4 border-t border-gray-100">
                          <input placeholder="Materia" className="flex-1 border rounded px-2 py-2 text-sm" value={newAssign.subject} onChange={e => setNewAssign({...newAssign, subject: e.target.value})} />
                          <div className="flex gap-2">
                            <select className="border rounded px-2 py-2 text-sm flex-1 md:w-32" value={newAssign.group} onChange={e => setNewAssign({...newAssign, group: e.target.value})}>
                                {GROUPS.map(g => <option key={g} value={g}>{g}</option>)}
                            </select>
                            <input type="number" min="1" max="8" className="border rounded px-2 py-2 text-sm w-16" value={newAssign.hours} onChange={e => setNewAssign({...newAssign, hours: e.target.value})} />
                            <button 
                                onClick={() => { setNewAssign({...newAssign, teacherId: teacher.id}); setTimeout(addAssignment, 0); }} 
                                className="bg-indigo-600 text-white px-4 py-2 rounded text-sm hover:bg-indigo-700 font-bold"
                            >
                                +
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Sección B: Disponibilidad */}
                      <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 md:p-6">
                        <div className="flex justify-between items-center mb-4">
                          <h3 className="font-bold text-gray-700 flex items-center gap-2 text-sm md:text-base">
                            <Clock className="w-4 h-4 text-green-500" /> Disponibilidad
                          </h3>
                        </div>
                        
                        {/* Gemini Smart Input */}
                        <div className="mb-6 bg-purple-50 p-3 md:p-4 rounded-lg border border-purple-100">
                           <label className="text-xs font-bold text-purple-800 mb-2 block flex items-center gap-2">
                             <Sparkles className="w-3 h-3" /> Bloqueo Inteligente (IA)
                           </label>
                           <div className="flex flex-col md:flex-row gap-2">
                             <input 
                               type="text" 
                               placeholder="Ej: No puedo los lunes..."
                               className="flex-1 border border-purple-200 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-300"
                               value={smartAvailInput}
                               onChange={(e) => setSmartAvailInput(e.target.value)}
                               onKeyDown={(e) => e.key === 'Enter' && handleSmartAvailability(teacher.id)}
                             />
                             <button 
                               onClick={() => handleSmartAvailability(teacher.id)}
                               disabled={isSmartAvailLoading}
                               className="bg-purple-600 text-white px-4 py-2 rounded text-sm font-bold hover:bg-purple-700 disabled:opacity-50"
                             >
                               {isSmartAvailLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Bloquear"}
                             </button>
                           </div>
                        </div>

                        {/* GRID Scrollable en movil */}
                        <div className="overflow-x-auto">
                            <div className="min-w-[500px]">
                                <div className="grid grid-cols-6 gap-1">
                                <div className="col-span-1"></div>
                                {DAYS.map(d => <div key={d} className="text-center text-[10px] md:text-xs font-bold text-gray-400 uppercase">{d.substring(0, 3)}</div>)}
                                
                                {TIME_SLOTS.map((slot, sIndex) => (
                                    <React.Fragment key={sIndex}>
                                    <div className="text-[10px] md:text-xs font-medium text-gray-400 text-right pr-2 py-2 flex items-center justify-end border-r border-gray-100">
                                        {slot.split(' - ')[0]}
                                    </div>
                                    {DAYS.map((d, dIndex) => {
                                        const isUnavailable = teacher.availability[`${dIndex}-${sIndex}`] === false;
                                        return (
                                        <div
                                            key={dIndex}
                                            onClick={() => toggleAvailability(teacher.id, dIndex, sIndex)}
                                            className={`
                                            h-10 md:h-12 border rounded-sm cursor-pointer transition-all flex items-center justify-center
                                            ${isUnavailable 
                                            ? 'bg-red-500 border-red-600 shadow-inner' 
                                            : 'bg-green-50 border-green-100 active:bg-green-200'
                                            }
                                            `}
                                        >
                                            {isUnavailable && <span className="text-white text-[10px] font-bold">X</span>}
                                        </div>
                                        );
                                    })}
                                    </React.Fragment>
                                ))}
                                </div>
                            </div>
                        </div>
                      </div>

                    </div>
                  );
                })()
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center text-gray-400 p-8 text-center hidden md:flex">
                  <Users className="w-16 h-16 mb-4 opacity-20" />
                  <p>Selecciona un docente para editar.</p>
                </div>
              )}
            </div>

            {/* Botón flotante GENERAR (Desktop) */}
            <div className="hidden md:block absolute bottom-6 right-8 z-40">
               <button
                 onClick={generateSchedule}
                 className={`
                   flex items-center gap-3 px-6 py-3 rounded-full font-bold text-white shadow-xl transition-all transform hover:scale-105
                   bg-gradient-to-r from-indigo-600 to-purple-600
                 `}
               >
                 {isGenerating ? 'Generando...' : (
                   <>
                     <Play className="w-5 h-5 fill-current" /> GENERAR HORARIOS
                   </>
                 )}
               </button>
            </div>

          </div>
        )}

        {/* TAB: RESULTADOS (Scroll horizontal habilitado) */}
        {activeTab === 'results' && (
          <div className="flex-1 overflow-y-auto p-4 md:p-8 bg-gray-100">
            {unassigned.length > 0 && (
              <div className="mb-6 bg-red-50 border border-red-200 rounded-lg p-4 flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-red-600 mt-0.5 shrink-0" />
                <div>
                  <h3 className="font-bold text-red-800 text-sm">Conflictos encontrados</h3>
                  <ul className="list-disc list-inside mt-1 text-xs md:text-sm text-red-800">
                    {unassigned.map((u, i) => (
                      <li key={i}><strong>{u.subject}</strong> ({u.group}): Faltan {u.remaining} horas.</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            <div className="space-y-8 md:space-y-12 pb-10">
              {GROUPS.map(group => (
                <div key={group} className="bg-white rounded-xl shadow-md overflow-hidden border border-gray-200">
                  <div className="bg-gray-800 text-white px-4 md:px-6 py-3">
                    <h3 className="font-bold text-base md:text-lg">{group}</h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse min-w-[600px]">
                        <thead>
                        <tr>
                            <th className="w-24 md:w-32 p-2 md:p-3 bg-gray-50 border-b border-r text-xs font-bold text-gray-500 sticky left-0 z-10">Horario</th>
                            {DAYS.map(d => <th key={d} className="p-2 md:p-3 bg-gray-50 border-b border-l text-xs font-bold text-gray-500">{d}</th>)}
                        </tr>
                        </thead>
                        <tbody>
                        {TIME_SLOTS.map((slot, sIndex) => (
                            <tr key={sIndex}>
                            <td className="p-2 md:p-3 border-r text-[10px] md:text-xs font-bold text-gray-400 bg-gray-50/30 whitespace-nowrap sticky left-0 z-10 bg-white">{slot}</td>
                            {DAYS.map((d, dIndex) => {
                                const cell = schedule[group]?.[`${dIndex}-${sIndex}`];
                                return (
                                <td key={dIndex} className="p-1 border-l h-16 md:h-20 align-top min-w-[100px]">
                                    {cell ? (
                                    <div className={`h-full rounded-sm md:rounded-md p-1 md:p-2 shadow-sm border-l-4 text-xs ${cell.color.replace('border-', 'border-l-')}`}>
                                        <span className="font-bold block truncate text-[10px] md:text-xs">{cell.subject}</span>
                                        <span className="opacity-90 text-[9px] md:text-[10px] block truncate">{cell.teacherName}</span>
                                    </div>
                                    ) : <div className="h-full bg-gray-50/30 border border-dashed border-gray-100"></div>}
                                </td>
                                );
                            })}
                            </tr>
                        ))}
                        </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}