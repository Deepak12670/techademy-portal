import { ProctorShell } from '../../components/Shell';
import { QuestionBank } from '../staff/QuestionBank';

export default function ProctorQuestions() {
  return (
    <ProctorShell active="questions">
      <div className="mx-auto max-w-[1400px] px-4 py-6 lg:px-6">
        <h1 className="text-[22px] font-semibold tracking-tight text-ink-900">Question bank</h1>
        <p className="mb-5 mt-1 text-sm text-ink-500">Add questions in any format, or upload many at once from a CSV or JSON file. You can edit and delete the questions you added, and add questions to exams you proctor before they go live.</p>
        <QuestionBank />
      </div>
    </ProctorShell>
  );
}
