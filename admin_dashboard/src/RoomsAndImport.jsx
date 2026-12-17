import React, { useState, useEffect } from 'react';
import axios from 'axios';
import * as XLSX from 'xlsx';
import toast from 'react-hot-toast';
import {
  Building,
  Layers,
  Plus,
  Upload,
  UserPlus,
  DoorOpen,
  Trash2,
  RefreshCw,
  FileSpreadsheet,
  Edit2,
  ArrowRightLeft,
  X,
  Users,
} from 'lucide-react';
import { API_BASE } from './config';

const FIXED_HOSTELS = [
  'MH1-Nelson Mandela',
  'MH2-Bhagat Singh',
  'MH3-Radha Krishna',
  'MH7',
  'PG-Bharati Mens hostel',
  'LH1',
  'LH2',
  'LH3',
  'LH4',
];

export default function RoomsAndImport({ user }) {
  const [wardens, setWardens] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [backendOutdated, setBackendOutdated] = useState(false);

  const [selectedHostel, setSelectedHostel] = useState(
    user?.role === 'hostel_admin' ? user.hostel_name : FIXED_HOSTELS[0]
  );
  const [selectedFloor, setSelectedFloor] = useState('');
  const [selectedWardenEmail, setSelectedWardenEmail] = useState('');

  // Manual Room form
  const [newRoomName, setNewRoomName] = useState('');
  const [creatingRoom, setCreatingRoom] = useState(false);

  // Manual Student form
  const [activeMode, setActiveMode] = useState('manual'); // 'manual' | 'bulk'
  const [studentForm, setStudentForm] = useState({
    room_name: '',
    name: '',
    studentId: '',
    email: '',
    phone_number: '',
    father_phone_number: '',
    mother_phone_number: '',
  });
  const [addingStudent, setAddingStudent] = useState(false);

  // Bulk Import state
  const [pasteText, setPasteText] = useState('');
  const [parsedRows, setParsedRows] = useState([]);
  const [importingBulk, setImportingBulk] = useState(false);

  // Room Details Modal state
  const [selectedRoom, setSelectedRoom] = useState(null);
  const [roomStudents, setRoomStudents] = useState([]);
  const [loadingRoomStudents, setLoadingRoomStudents] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState(null);

  // Edit Student Modal state
  const [editingStudent, setEditingStudent] = useState(null);
  const [editForm, setEditForm] = useState({
    name: '',
    studentId: '',
    email: '',
    phone_number: '',
    father_phone_number: '',
    mother_phone_number: '',
  });
  const [savingEdit, setSavingEdit] = useState(false);

  // Migrate Student Modal state
  const [migratingStudent, setMigratingStudent] = useState(null);
  const [migrateHostel, setMigrateHostel] = useState(FIXED_HOSTELS[0]);
  const [migrateFloor, setMigrateFloor] = useState('');
  const [migrateWardenEmail, setMigrateWardenEmail] = useState('');
  const [migrateRoomName, setMigrateRoomName] = useState('');
  const [migrating, setMigrating] = useState(false);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setLoading(true);
    setBackendOutdated(false);
    try {
      const [wardensRes, roomsRes] = await Promise.allSettled([
        axios.get(`${API_BASE}/admin/wardens`),
        axios.get(`${API_BASE}/admin/rooms`),
      ]);

      if (wardensRes.status === 'fulfilled') {
        setWardens(wardensRes.value.data || []);
      } else {
        toast.error('Failed to load wardens');
      }

      if (roomsRes.status === 'fulfilled') {
        setRooms(roomsRes.value.data || []);
      } else {
        const status = roomsRes.reason?.response?.status;
        if (status === 404) {
          setBackendOutdated(true);
          toast.error('Backend /api/admin/rooms not deployed yet (404)');
        } else {
          toast.error('Failed to load rooms');
        }
      }
    } finally {
      setLoading(false);
    }
  };

  const hostelWardens = wardens.filter((w) => w.hostel_name === selectedHostel);
  const availableFloors = [
    ...new Set(hostelWardens.map((w) => w.floor_number).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  useEffect(() => {
    if (availableFloors.length > 0) {
      if (!availableFloors.includes(selectedFloor)) {
        setSelectedFloor(availableFloors[0]);
      }
    } else {
      setSelectedFloor('');
    }
  }, [selectedHostel, wardens]);

  const matchingWardens = hostelWardens.filter(
    (w) => !selectedFloor || w.floor_number === selectedFloor
  );

  useEffect(() => {
    if (matchingWardens.length > 0) {
      if (!matchingWardens.some((w) => w.email === selectedWardenEmail)) {
        setSelectedWardenEmail(matchingWardens[0].email);
      }
    } else {
      setSelectedWardenEmail('');
    }
  }, [selectedHostel, selectedFloor, wardens]);

  // Derived options for Migrate modal
  const migrateHostelWardens = wardens.filter(
    (w) => w.hostel_name === migrateHostel
  );
  const migrateFloors = [
    ...new Set(migrateHostelWardens.map((w) => w.floor_number).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  useEffect(() => {
    if (migrateFloors.length > 0) {
      if (!migrateFloors.includes(migrateFloor)) {
        setMigrateFloor(migrateFloors[0]);
      }
    } else {
      setMigrateFloor('');
    }
  }, [migrateHostel, wardens]);

  const migrateMatchingWardens = migrateHostelWardens.filter(
    (w) => !migrateFloor || w.floor_number === migrateFloor
  );

  useEffect(() => {
    if (migrateMatchingWardens.length > 0) {
      if (!migrateMatchingWardens.some((w) => w.email === migrateWardenEmail)) {
        setMigrateWardenEmail(migrateMatchingWardens[0].email);
      }
    } else {
      setMigrateWardenEmail('');
    }
  }, [migrateHostel, migrateFloor, wardens]);

  const migrateTargetRooms = rooms
    .filter(
      (r) =>
        r.hostel_name === migrateHostel &&
        (!migrateFloor || r.floor_number === migrateFloor) &&
        (!migrateWardenEmail || r.warden_email === migrateWardenEmail)
    )
    .sort((a, b) =>
      (a.name || '').localeCompare(b.name || '', undefined, {
        numeric: true,
        sensitivity: 'base',
      })
    );

  const filteredRooms = rooms
    .filter((r) => {
      if (r.hostel_name !== selectedHostel) return false;
      if (selectedFloor && r.floor_number !== selectedFloor) return false;
      if (selectedWardenEmail && r.warden_email !== selectedWardenEmail) return false;
      return true;
    })
    .sort((a, b) =>
      (a.name || '').localeCompare(b.name || '', undefined, {
        numeric: true,
        sensitivity: 'base',
      })
    );

  const openRoomDetails = async (room) => {
    setSelectedRoom(room);
    setLoadingRoomStudents(true);
    try {
      const res = await axios.get(`${API_BASE}/admin/rooms/${room.id}/students`);
      setRoomStudents(res.data.students || []);
    } catch (err) {
      toast.error('Failed to load room students');
      setRoomStudents([]);
    } finally {
      setLoadingRoomStudents(false);
    }
  };

  const handleCreateRoom = async (e) => {
    e.preventDefault();
    if (!newRoomName.trim()) return;
    if (!selectedWardenEmail) {
      toast.error('No warden assigned to this hostel & floor');
      return;
    }

    setCreatingRoom(true);
    try {
      await axios.post(`${API_BASE}/admin/rooms`, {
        hostel_name: selectedHostel,
        floor_number: selectedFloor,
        warden_email: selectedWardenEmail,
        room_name: newRoomName.trim(),
      });
      toast.success(`Room ${newRoomName.trim()} created`);
      setNewRoomName('');
      fetchData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to create room');
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleDeleteRoom = async (e, room) => {
    e.stopPropagation();
    if (
      !window.confirm(
        `Delete Room ${room.name} and its ${room.student_count} student(s)?`
      )
    ) {
      return;
    }
    try {
      await axios.delete(`${API_BASE}/admin/rooms/${room.id}`);
      toast.success(`Room ${room.name} deleted`);
      if (selectedRoom?.id === room.id) {
        setSelectedRoom(null);
      }
      fetchData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to delete room');
    }
  };

  const handleAddStudent = async (e) => {
    e.preventDefault();
    if (!selectedWardenEmail) {
      toast.error('No warden assigned to this hostel & floor');
      return;
    }
    setAddingStudent(true);
    try {
      await axios.post(`${API_BASE}/admin/students`, {
        hostel_name: selectedHostel,
        floor_number: selectedFloor,
        warden_email: selectedWardenEmail,
        ...studentForm,
      });
      toast.success(`Student ${studentForm.name} added`);
      setStudentForm({
        room_name: studentForm.room_name,
        name: '',
        studentId: '',
        email: '',
        phone_number: '',
        father_phone_number: '',
        mother_phone_number: '',
      });
      fetchData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to add student');
    } finally {
      setAddingStudent(false);
    }
  };

  const openEditStudent = (student) => {
    setEditingStudent(student);
    setEditForm({
      name: student.name || '',
      studentId: student.studentId || '',
      email: student.email || '',
      phone_number: student.phone_number || '',
      father_phone_number: student.father_phone_number || '',
      mother_phone_number: student.mother_phone_number || '',
    });
  };

  const handleSaveStudentEdit = async (e) => {
    e.preventDefault();
    if (!editingStudent) return;
    setSavingEdit(true);
    try {
      await axios.put(`${API_BASE}/admin/students/${editingStudent.db_id}`, editForm);
      toast.success('Student updated');
      setEditingStudent(null);
      if (selectedRoom) {
        openRoomDetails(selectedRoom);
      }
      fetchData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to update student');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteStudent = async (student) => {
    if (!window.confirm(`Delete student ${student.name} (${student.studentId})?`)) {
      return;
    }
    try {
      await axios.delete(`${API_BASE}/admin/students/${student.db_id}`);
      toast.success(`Deleted ${student.name}`);
      if (selectedRoom) {
        openRoomDetails(selectedRoom);
      }
      fetchData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to delete student');
    }
  };

  const openMigrateModal = (student) => {
    setMigratingStudent(student);
    setMigrateHostel(
      user?.role === 'hostel_admin'
        ? user.hostel_name
        : selectedRoom?.hostel_name || selectedHostel
    );
    setMigrateFloor(selectedRoom?.floor_number || selectedFloor || '');
    setMigrateRoomName('');
  };

  const handleMigrateStudent = async (e) => {
    e.preventDefault();
    if (!migratingStudent) return;
    if (!migrateWardenEmail) {
      toast.error('No warden assigned to the target hostel & floor');
      return;
    }
    if (!migrateRoomName.trim()) {
      toast.error('Please select or enter a target room');
      return;
    }

    setMigrating(true);
    try {
      await axios.post(`${API_BASE}/admin/students/${migratingStudent.db_id}/migrate`, {
        hostel_name: migrateHostel,
        floor_number: migrateFloor,
        warden_email: migrateWardenEmail,
        room_name: migrateRoomName.trim(),
      });
      toast.success(
        `${migratingStudent.name} migrated to ${migrateHostel} - Room ${migrateRoomName.trim()}`
      );
      setMigratingStudent(null);
      if (selectedRoom) {
        openRoomDetails(selectedRoom);
      }
      fetchData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Migration failed');
    } finally {
      setMigrating(false);
    }
  };

  const mapMatrixToStudents = (rows) => {
    const result = [];
    for (const cols of rows) {
      if (!Array.isArray(cols) || cols.length < 4) continue;
      const first = (cols[0] ?? '').toString().trim().toLowerCase();
      if (first.includes('sl.no') || first.includes('sl no')) continue;

      const room_name = (cols[1] ?? '').toString().trim();
      const studentId = (cols[2] ?? '').toString().trim();
      const name = (cols[3] ?? '').toString().trim();
      const phone_number = (cols[4] ?? '').toString().trim();
      const email = (cols[5] ?? '').toString().trim();
      const father_phone_number = (cols[6] ?? '').toString().trim();
      const mother_phone_number = (cols[7] ?? '').toString().trim();

      if (!room_name || !studentId || !name) continue;
      result.push({
        room_name,
        studentId,
        name,
        phone_number,
        email,
        father_phone_number,
        mother_phone_number,
      });
    }
    return result;
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(firstSheet, { header: 1 });
      const mapped = mapMatrixToStudents(rows);
      setParsedRows(mapped);
      if (mapped.length === 0) {
        toast.error('No valid student rows found in file');
      } else {
        toast.success(`Parsed ${mapped.length} student rows from ${file.name}`);
      }
    } catch (err) {
      toast.error('Could not parse Excel/CSV file');
    }
  };

  const handleParsePaste = () => {
    if (!pasteText.trim()) return;
    const lines = pasteText.split('\n').filter((l) => l.trim().length > 0);
    const matrix = lines.map((line) =>
      line.includes('\t') ? line.split('\t') : line.split(',')
    );
    const mapped = mapMatrixToStudents(matrix);
    setParsedRows(mapped);
    if (mapped.length === 0) {
      toast.error('No valid rows found. Check column order.');
    } else {
      toast.success(`Parsed ${mapped.length} rows`);
    }
  };

  const handleBulkImport = async () => {
    if (!selectedWardenEmail) {
      toast.error('No warden assigned to this hostel & floor');
      return;
    }
    if (parsedRows.length === 0) return;

    setImportingBulk(true);
    try {
      const res = await axios.post(`${API_BASE}/admin/students/bulk`, {
        hostel_name: selectedHostel,
        floor_number: selectedFloor,
        warden_email: selectedWardenEmail,
        students: parsedRows,
      });
      toast.success(
        `Imported ${res.data.imported} students (${res.data.roomsCreated} new rooms, ${res.data.skipped} skipped)`
      );
      setParsedRows([]);
      setPasteText('');
      fetchData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Bulk import failed');
    } finally {
      setImportingBulk(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap justify-between items-center gap-4">
        <div>
          <h2 className="text-2xl font-bold text-gray-900 tracking-tight">
            Rooms & Student Onboarding
          </h2>
          <p className="text-sm text-gray-500 mt-1">
            Create rooms, add or bulk-import students, and click any room below to manage or migrate students.
          </p>
        </div>
        <button
          onClick={fetchData}
          className="inline-flex items-center px-3.5 py-2 bg-white border border-gray-200 rounded-xl text-sm font-medium text-gray-700 hover:bg-gray-50"
        >
          <RefreshCw className="w-4 h-4 mr-2" /> Refresh
        </button>
      </div>

      {/* Outdated Backend Banner */}
      {backendOutdated && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl p-4 text-sm">
          <p className="font-semibold">Backend update required</p>
          <p className="mt-1 text-xs text-amber-800">
            <code>{API_BASE}/admin/rooms</code> returned 404. Deploy the updated{' '}
            <code>hostel_face_attendance/backend</code> to Vercel, or run it locally and set{' '}
            <code>VITE_API_BASE=http://localhost:3000/api</code> in <code>admin_dashboard/.env</code>.
          </p>
        </div>
      )}

      {/* Location Selector */}
      <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="flex items-center text-xs font-semibold text-gray-500 mb-1.5 uppercase tracking-wider">
              <Building className="w-3.5 h-3.5 mr-1.5" /> Hostel Name
            </label>
            <select
              disabled={user?.role === 'hostel_admin'}
              value={selectedHostel}
              onChange={(e) => setSelectedHostel(e.target.value)}
              className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#1e3a8a] disabled:bg-gray-100"
            >
              {FIXED_HOSTELS.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="flex items-center text-xs font-semibold text-gray-500 mb-1.5 uppercase tracking-wider">
              <Layers className="w-3.5 h-3.5 mr-1.5" /> Floor
            </label>
            <select
              value={selectedFloor}
              onChange={(e) => setSelectedFloor(e.target.value)}
              className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#1e3a8a]"
            >
              {availableFloors.length === 0 ? (
                <option value="">No floors / wardens assigned</option>
              ) : (
                availableFloors.map((f) => (
                  <option key={f} value={f}>
                    Floor {f}
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label className="flex items-center text-xs font-semibold text-gray-500 mb-1.5 uppercase tracking-wider">
              Assigned Warden
            </label>
            <select
              value={selectedWardenEmail}
              onChange={(e) => setSelectedWardenEmail(e.target.value)}
              className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#1e3a8a]"
            >
              {matchingWardens.length === 0 ? (
                <option value="">No warden found</option>
              ) : (
                matchingWardens.map((w) => (
                  <option key={w.email} value={w.email}>
                    {w.name || w.email} {w.block_name ? `(${w.block_name})` : ''}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>
      </div>

      {/* Add Room + Add / Import Students */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Add Room Card */}
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 h-fit">
          <h3 className="text-lg font-semibold text-gray-800 flex items-center mb-4">
            <DoorOpen className="w-5 h-5 mr-2 text-[#1e3a8a]" /> Add Room
          </h3>
          <form onSubmit={handleCreateRoom} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">
                Room Number / Name
              </label>
              <input
                type="text"
                required
                placeholder="e.g. 101"
                value={newRoomName}
                onChange={(e) => setNewRoomName(e.target.value)}
                className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#1e3a8a]"
              />
            </div>
            <button
              type="submit"
              disabled={creatingRoom || !selectedWardenEmail}
              className="w-full bg-[#1e3a8a] text-white py-2.5 rounded-xl text-sm font-semibold hover:bg-[#1e40af] disabled:opacity-50 inline-flex items-center justify-center"
            >
              <Plus className="w-4 h-4 mr-1.5" />
              {creatingRoom ? 'Creating...' : 'Create Room'}
            </button>
          </form>
        </div>

        {/* Manual Student or Bulk Excel Import */}
        <div className="lg:col-span-2 bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
          <div className="flex items-center justify-between border-b border-gray-100 pb-4 mb-5">
            <div className="flex space-x-2">
              <button
                onClick={() => setActiveMode('manual')}
                className={`px-4 py-2 rounded-xl text-sm font-semibold inline-flex items-center transition-colors ${
                  activeMode === 'manual'
                    ? 'bg-[#1e3a8a] text-white'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                <UserPlus className="w-4 h-4 mr-1.5" /> Manual Add Student
              </button>
              <button
                onClick={() => setActiveMode('bulk')}
                className={`px-4 py-2 rounded-xl text-sm font-semibold inline-flex items-center transition-colors ${
                  activeMode === 'bulk'
                    ? 'bg-[#1e3a8a] text-white'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                <FileSpreadsheet className="w-4 h-4 mr-1.5" /> Bulk Import (Excel / CSV)
              </button>
            </div>
          </div>

          {activeMode === 'manual' ? (
            <form
              onSubmit={handleAddStudent}
              className="grid grid-cols-1 md:grid-cols-2 gap-4"
            >
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">
                  Room Number *
                </label>
                <input
                  type="text"
                  required
                  list="existing-rooms-list"
                  placeholder="Select or type room (e.g. 101)"
                  value={studentForm.room_name}
                  onChange={(e) =>
                    setStudentForm({ ...studentForm, room_name: e.target.value })
                  }
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#1e3a8a]"
                />
                <datalist id="existing-rooms-list">
                  {filteredRooms.map((r) => (
                    <option key={r.id} value={r.name} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">
                  Register Number *
                </label>
                <input
                  type="text"
                  required
                  value={studentForm.studentId}
                  onChange={(e) =>
                    setStudentForm({ ...studentForm, studentId: e.target.value })
                  }
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#1e3a8a]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">
                  Student Name *
                </label>
                <input
                  type="text"
                  required
                  value={studentForm.name}
                  onChange={(e) =>
                    setStudentForm({ ...studentForm, name: e.target.value })
                  }
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#1e3a8a]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">
                  Email
                </label>
                <input
                  type="email"
                  value={studentForm.email}
                  onChange={(e) =>
                    setStudentForm({ ...studentForm, email: e.target.value })
                  }
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#1e3a8a]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">
                  Student Phone
                </label>
                <input
                  type="text"
                  value={studentForm.phone_number}
                  onChange={(e) =>
                    setStudentForm({ ...studentForm, phone_number: e.target.value })
                  }
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#1e3a8a]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">
                  Father Phone
                </label>
                <input
                  type="text"
                  value={studentForm.father_phone_number}
                  onChange={(e) =>
                    setStudentForm({
                      ...studentForm,
                      father_phone_number: e.target.value,
                    })
                  }
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#1e3a8a]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">
                  Mother Phone
                </label>
                <input
                  type="text"
                  value={studentForm.mother_phone_number}
                  onChange={(e) =>
                    setStudentForm({
                      ...studentForm,
                      mother_phone_number: e.target.value,
                    })
                  }
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#1e3a8a]"
                />
              </div>
              <div className="md:col-span-2 pt-2">
                <button
                  type="submit"
                  disabled={addingStudent || !selectedWardenEmail}
                  className="bg-[#1e3a8a] text-white px-5 py-2.5 rounded-xl text-sm font-semibold hover:bg-[#1e40af] disabled:opacity-50"
                >
                  {addingStudent ? 'Saving...' : 'Add Student'}
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="bg-blue-50/60 border border-blue-100 rounded-xl p-3 text-xs text-blue-900">
                Expected columns:{' '}
                <span className="font-semibold">
                  Sl.No | Room No | Reg No | Name | Mobile | Email | Father Phone | Mother Phone
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="cursor-pointer inline-flex items-center px-4 py-2.5 bg-green-600 text-white rounded-xl text-sm font-semibold hover:bg-green-700">
                  <Upload className="w-4 h-4 mr-2" />
                  Upload Excel / CSV (.xlsx, .xls, .csv)
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">
                  Or Paste Spreadsheet Rows (Tab or Comma Separated)
                </label>
                <textarea
                  rows={4}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder="1&#9;101&#9;9921004001&#9;Rahul Kumar&#9;9876543210&#9;rahul@klu.ac.in&#9;9876543211&#9;9876543212"
                  className="w-full border border-gray-200 rounded-xl p-3 text-xs font-mono outline-none focus:ring-2 focus:ring-[#1e3a8a]"
                />
                <button
                  type="button"
                  onClick={handleParsePaste}
                  className="mt-2 px-4 py-2 bg-gray-100 text-gray-800 rounded-xl text-xs font-semibold hover:bg-gray-200"
                >
                  Preview Pasted Rows
                </button>
              </div>

              {parsedRows.length > 0 && (
                <div className="border border-gray-200 rounded-xl overflow-hidden">
                  <div className="bg-gray-50 px-4 py-2.5 flex justify-between items-center border-b border-gray-200">
                    <span className="text-xs font-semibold text-gray-700">
                      Ready to import {parsedRows.length} student(s) into{' '}
                      {selectedHostel} - Floor {selectedFloor}
                    </span>
                    <button
                      onClick={handleBulkImport}
                      disabled={importingBulk}
                      className="bg-[#1e3a8a] text-white px-4 py-1.5 rounded-lg text-xs font-semibold hover:bg-[#1e40af] disabled:opacity-50"
                    >
                      {importingBulk ? 'Importing...' : 'Import All'}
                    </button>
                  </div>
                  <div className="max-h-48 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-white text-gray-500 border-b border-gray-100">
                        <tr>
                          <th className="py-2 px-3">Room</th>
                          <th className="py-2 px-3">Reg No</th>
                          <th className="py-2 px-3">Name</th>
                          <th className="py-2 px-3">Mobile</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-50">
                        {parsedRows.slice(0, 15).map((r, i) => (
                          <tr key={i}>
                            <td className="py-2 px-3 font-medium">{r.room_name}</td>
                            <td className="py-2 px-3 font-mono">{r.studentId}</td>
                            <td className="py-2 px-3">{r.name}</td>
                            <td className="py-2 px-3">{r.phone_number || '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Rooms Table */}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center">
          <div>
            <h3 className="font-semibold text-gray-800">
              Rooms in {selectedHostel}
              {selectedFloor ? ` - Floor ${selectedFloor}` : ''}
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Click any room to view, edit, delete, or migrate students
            </p>
          </div>
          <span className="text-xs font-medium text-gray-500">
            {filteredRooms.length} room(s)
          </span>
        </div>
        {loading ? (
          <div className="p-8 text-center text-gray-500 text-sm">Loading rooms...</div>
        ) : filteredRooms.length === 0 ? (
          <div className="p-8 text-center text-gray-500 text-sm">
            No rooms found for this selection.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse whitespace-nowrap">
              <thead>
                <tr className="bg-gray-50 text-gray-500 text-xs font-semibold uppercase tracking-wider border-b border-gray-100">
                  <th className="py-3.5 px-5">Room</th>
                  <th className="py-3.5 px-5">Block / Floor</th>
                  <th className="py-3.5 px-5">Warden</th>
                  <th className="py-3.5 px-5">Students</th>
                  <th className="py-3.5 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50 text-sm">
                {filteredRooms.map((room) => (
                  <tr
                    key={room.id}
                    onClick={() => openRoomDetails(room)}
                    className="hover:bg-blue-50/40 cursor-pointer transition-colors"
                  >
                    <td className="py-3.5 px-5 font-semibold text-[#1e3a8a] underline-offset-2 hover:underline">
                      Room {room.name}
                    </td>
                    <td className="py-3.5 px-5 text-gray-600">
                      {room.block_name || '-'} / Floor {room.floor_number || '-'}
                    </td>
                    <td className="py-3.5 px-5 text-gray-600">
                      {room.warden_name || room.warden_email}
                    </td>
                    <td className="py-3.5 px-5">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-[#1e3a8a]">
                        <Users className="w-3 h-3 mr-1" />
                        {room.student_count}
                      </span>
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      <button
                        onClick={(e) => handleDeleteRoom(e, room)}
                        className="p-1.5 text-gray-400 hover:text-red-600 rounded-lg transition-colors"
                        title="Delete Room"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Room Details Modal */}
      {selectedRoom && (
        <div className="fixed inset-0 bg-black/50 z-40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center bg-gray-50">
              <div>
                <h3 className="text-lg font-bold text-gray-900">
                  Room {selectedRoom.name} Details
                </h3>
                <p className="text-xs text-gray-500">
                  {selectedRoom.hostel_name} • Block {selectedRoom.block_name || '-'} • Floor{' '}
                  {selectedRoom.floor_number || '-'}
                </p>
              </div>
              <button
                onClick={() => setSelectedRoom(null)}
                className="p-2 text-gray-400 hover:text-gray-700 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto flex-1">
              {loadingRoomStudents ? (
                <div className="py-12 text-center text-sm text-gray-500">
                  Loading students...
                </div>
              ) : roomStudents.length === 0 ? (
                <div className="py-12 text-center text-sm text-gray-500">
                  No students assigned to Room {selectedRoom.name}.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse whitespace-nowrap text-sm">
                    <thead>
                      <tr className="text-xs font-semibold text-gray-500 uppercase border-b border-gray-100">
                        <th className="py-3 px-4">Student</th>
                        <th className="py-3 px-4">Reg No</th>
                        <th className="py-3 px-4">Contact</th>
                        <th className="py-3 px-4">Parent Phones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {roomStudents.map((stu) => (
                        <tr
                          key={stu.db_id}
                          onClick={() => setSelectedStudent(stu)}
                          className="hover:bg-blue-50/40 cursor-pointer transition-colors"
                        >
                          <td className="py-3 px-4 font-semibold text-[#1e3a8a] hover:underline">
                            {stu.name}
                          </td>
                          <td className="py-3 px-4 font-mono text-xs text-gray-600">
                            {stu.studentId}
                          </td>
                          <td className="py-3 px-4 text-xs text-gray-600">
                            <div>{stu.email || '-'}</div>
                            <div>{stu.phone_number || '-'}</div>
                          </td>
                          <td className="py-3 px-4 text-xs text-gray-600">
                            <div>F: {stu.father_phone_number || '-'}</div>
                            <div>M: {stu.mother_phone_number || '-'}</div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Student Action Modal (opens when clicking a student) */}
      {selectedStudent && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6">
            <div className="flex justify-between items-start mb-4">
              <div>
                <h3 className="text-lg font-bold text-gray-900">
                  {selectedStudent.name}
                </h3>
                <p className="text-xs font-mono text-gray-500 mt-0.5">
                  {selectedStudent.studentId} • Room {selectedRoom?.name}
                </p>
              </div>
              <button
                onClick={() => setSelectedStudent(null)}
                className="p-1.5 text-gray-400 hover:text-gray-700 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-gray-50 rounded-xl p-3.5 text-xs text-gray-600 space-y-1 mb-5">
              <div>Email: {selectedStudent.email || '-'}</div>
              <div>Student Phone: {selectedStudent.phone_number || '-'}</div>
              <div>Father Phone: {selectedStudent.father_phone_number || '-'}</div>
              <div>Mother Phone: {selectedStudent.mother_phone_number || '-'}</div>
            </div>

            <div className="space-y-2.5">
              <button
                onClick={() => {
                  const s = selectedStudent;
                  setSelectedStudent(null);
                  openEditStudent(s);
                }}
                className="w-full px-4 py-2.5 rounded-xl text-sm font-semibold text-[#1e3a8a] bg-blue-50 hover:bg-blue-100 flex items-center justify-center"
              >
                <Edit2 className="w-4 h-4 mr-2" /> Edit Student Details
              </button>
              <button
                onClick={() => {
                  const s = selectedStudent;
                  setSelectedStudent(null);
                  openMigrateModal(s);
                }}
                className="w-full px-4 py-2.5 rounded-xl text-sm font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 flex items-center justify-center"
              >
                <ArrowRightLeft className="w-4 h-4 mr-2" /> Migrate to Another Room / Hostel
              </button>
              <button
                onClick={() => {
                  const s = selectedStudent;
                  setSelectedStudent(null);
                  handleDeleteStudent(s);
                }}
                className="w-full px-4 py-2.5 rounded-xl text-sm font-semibold text-red-600 bg-red-50 hover:bg-red-100 flex items-center justify-center"
              >
                <Trash2 className="w-4 h-4 mr-2" /> Delete Student
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Student Modal */}
      {editingStudent && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-bold text-gray-900">Edit Student Details</h3>
              <button
                onClick={() => setEditingStudent(null)}
                className="p-1.5 text-gray-400 hover:text-gray-700 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveStudentEdit} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">
                  Name *
                </label>
                <input
                  type="text"
                  required
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">
                  Register Number *
                </label>
                <input
                  type="text"
                  required
                  value={editForm.studentId}
                  onChange={(e) =>
                    setEditForm({ ...editForm, studentId: e.target.value })
                  }
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    value={editForm.email}
                    onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1">
                    Student Phone
                  </label>
                  <input
                    type="text"
                    value={editForm.phone_number}
                    onChange={(e) =>
                      setEditForm({ ...editForm, phone_number: e.target.value })
                    }
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1">
                    Father Phone
                  </label>
                  <input
                    type="text"
                    value={editForm.father_phone_number}
                    onChange={(e) =>
                      setEditForm({ ...editForm, father_phone_number: e.target.value })
                    }
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1">
                    Mother Phone
                  </label>
                  <input
                    type="text"
                    value={editForm.mother_phone_number}
                    onChange={(e) =>
                      setEditForm({ ...editForm, mother_phone_number: e.target.value })
                    }
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end space-x-2 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingStudent(null)}
                  className="px-4 py-2 rounded-xl text-sm font-medium text-gray-600 hover:bg-gray-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-4 py-2 rounded-xl text-sm font-semibold bg-[#1e3a8a] text-white hover:bg-[#1e40af] disabled:opacity-50"
                >
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Migrate Student Modal */}
      {migratingStudent && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6">
            <div className="flex justify-between items-center mb-4">
              <div>
                <h3 className="text-lg font-bold text-gray-900">Migrate Student</h3>
                <p className="text-xs text-gray-500">
                  Move {migratingStudent.name} ({migratingStudent.studentId}) to another room or hostel
                </p>
              </div>
              <button
                onClick={() => setMigratingStudent(null)}
                className="p-1.5 text-gray-400 hover:text-gray-700 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleMigrateStudent} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">
                  Target Hostel
                </label>
                <select
                  disabled={user?.role === 'hostel_admin'}
                  value={migrateHostel}
                  onChange={(e) => setMigrateHostel(e.target.value)}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm disabled:bg-gray-100"
                >
                  {FIXED_HOSTELS.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">
                  Target Floor
                </label>
                <select
                  value={migrateFloor}
                  onChange={(e) => setMigrateFloor(e.target.value)}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm"
                >
                  {migrateFloors.length === 0 ? (
                    <option value="">No floors / wardens assigned</option>
                  ) : (
                    migrateFloors.map((f) => (
                      <option key={f} value={f}>
                        Floor {f}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">
                  Target Warden
                </label>
                <select
                  value={migrateWardenEmail}
                  onChange={(e) => setMigrateWardenEmail(e.target.value)}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm"
                >
                  {migrateMatchingWardens.length === 0 ? (
                    <option value="">No warden found</option>
                  ) : (
                    migrateMatchingWardens.map((w) => (
                      <option key={w.email} value={w.email}>
                        {w.name || w.email} {w.block_name ? `(${w.block_name})` : ''}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">
                  Target Room *
                </label>
                <input
                  type="text"
                  required
                  list="migrate-rooms-list"
                  placeholder="Select or type target room (e.g. 204)"
                  value={migrateRoomName}
                  onChange={(e) => setMigrateRoomName(e.target.value)}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm"
                />
                <datalist id="migrate-rooms-list">
                  {migrateTargetRooms.map((r) => (
                    <option key={r.id} value={r.name} />
                  ))}
                </datalist>
              </div>

              <div className="flex justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setMigratingStudent(null)}
                  className="px-4 py-2 rounded-xl text-sm font-medium text-gray-600 hover:bg-gray-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={migrating || !migrateWardenEmail}
                  className="px-4 py-2 rounded-xl text-sm font-semibold bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50"
                >
                  {migrating ? 'Migrating...' : 'Confirm Migration'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
