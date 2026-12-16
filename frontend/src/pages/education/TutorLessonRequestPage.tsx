import { type FormEvent, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import CalendarMonthOutlinedIcon from "@mui/icons-material/CalendarMonthOutlined";
import CheckCircleOutlineOutlinedIcon from "@mui/icons-material/CheckCircleOutlineOutlined";
import AppLayout from "../../layouts/AppLayout";
import EducationBackBar from "../../components/education/EducationBackBar";
import { getVerifiedTutor, requestTutorLesson, type TutorSummary } from "../../lib/educationApi";
import "../../components/education/courses.css";

const TutorLessonRequestPage = () => {
  const { id = "" } = useParams();
  const [tutor, setTutor] = useState<TutorSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [reference, setReference] = useState("");
  useEffect(() => { void getVerifiedTutor(id).then(setTutor).catch(() => setTutor(null)).finally(() => setLoading(false)); }, [id]);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true); setMessage("");
    try {
      const result = await requestTutorLesson(id, { subject: String(data.get("subject") || ""), preferred_date: String(data.get("date") || ""), preferred_time: String(data.get("time") || ""), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", delivery_mode: String(data.get("mode") || "video") as "video", duration_minutes: Number(data.get("duration") || 60), message: String(data.get("message") || "") });
      setReference(result.request.id); setMessage(result.message);
    } catch (error) { setMessage((error as { response?: { data?: { message?: string; error?: string } } }).response?.data?.message || (error as { response?: { data?: { error?: string } } }).response?.data?.error || "Could not send this lesson request."); }
    finally { setBusy(false); }
  };
};
export default TutorLessonRequestPage;