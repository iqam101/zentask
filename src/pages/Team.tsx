import { useEffect, useState } from 'react';
import { db } from '@/lib/api';
import { CrudList } from '@/components/CrudList';
import { Badge, PageHeader, Tabs } from '@/components/ui';
import { fmtDate, money } from '@/lib/format';

type Tab = 'people' | 'projects';

export default function Team() {
  const [tab, setTab] = useState<Tab>('people');
  return (
    <div>
      <PageHeader title="Employees" subtitle="Employees, interns and their projects. Salary payments live in Accounts → Payroll." />
      <Tabs<Tab> full className="mb-4" value={tab} onChange={setTab} tabs={[{ value: 'people', label: 'People' }, { value: 'projects', label: 'Projects' }]} />
      {tab === 'people' && (
        <CrudList
          table="employees"
          addLabel="Add person"
          defaults={{ is_hired: 1, salary_type: 'monthly_fixed' }}
          searchKeys={['employee_name', 'position', 'email', 'skills']}
          fields={[
            { key: 'employee_name', label: 'Name', required: true },
            { key: 'position', label: 'Position' },
            { key: 'email', label: 'Email', type: 'email' },
            { key: 'phone', label: 'Phone' },
            { key: 'is_hired', label: 'Hired', type: 'toggle' },
            { key: 'is_intern', label: 'Intern', type: 'toggle' },
            { key: 'hire_date', label: 'Joined', type: 'date' },
            { key: 'internship_end_date', label: 'Internship ends', type: 'date' },
            { key: 'salary_type', label: 'Pay type', type: 'select', options: [{ value: 'monthly_fixed', label: 'Monthly fixed' }, { value: 'per_unit', label: 'Per unit / task' }, { value: 'unpaid', label: 'Unpaid' }] },
            { key: 'salary_rate', label: 'Rate (LKR)', type: 'number' },
            { key: 'next_payment_date', label: 'Next payment', type: 'date' },
            { key: 'bank_name', label: 'Bank' },
            { key: 'bank_account_number', label: 'Account number' },
            { key: 'bank_branch', label: 'Branch' },
            { key: 'cv_url', label: 'CV link', type: 'url' },
            { key: 'contract_url', label: 'Contract link', type: 'url' },
            { key: 'skills', label: 'Skills', type: 'textarea' },
            { key: 'address', label: 'Address', type: 'textarea' },
            { key: 'notes', label: 'Notes', type: 'textarea' },
          ]}
          columns={[
            { label: 'Name', render: (r: any) => <div><div className="font-medium">{r.employee_name}</div><div className="text-xs text-ink-faint">{r.email}</div></div> },
            { label: 'Role', render: (r: any) => <div className="flex flex-wrap items-center gap-1">{r.position}{r.is_intern ? <Badge tone="blue">Intern</Badge> : null}{!r.is_hired ? <Badge>Candidate</Badge> : null}</div> },
            { label: 'Phone', render: (r: any) => r.phone },
            { label: 'Next pay', render: (r: any) => fmtDate(r.next_payment_date) },
            { label: 'Rate', align: 'right', render: (r: any) => (r.salary_rate ? money(r.salary_rate) : '') },
          ]}
          mobile={(r: any) => ({ title: r.employee_name, subtitle: [r.position, r.is_intern ? 'Intern' : null, r.phone].filter(Boolean).join(' · '), right: r.salary_rate ? money(r.salary_rate) : undefined })}
        />
      )}
      {tab === 'projects' && <Projects />}
    </div>
  );
}

function Projects() {
  const [people, setPeople] = useState<{ id: string; employee_name: string }[]>([]);
  useEffect(() => {
    db.list('employees').then(setPeople);
  }, []);
  const nameOf = (id: string) => people.find((p) => p.id === id)?.employee_name ?? '';
  return (
    <CrudList
      table="employee_projects"
      addLabel="Add project"
      defaults={{ status: 'in_progress' }}
      searchKeys={['project_name', 'description']}
      fields={[
        { key: 'project_name', label: 'Project', required: true },
        { key: 'employee_id', label: 'Employee', type: 'select', required: true, options: people.map((p) => ({ value: p.id, label: p.employee_name })) },
        { key: 'status', label: 'Status', type: 'select', options: [{ value: 'in_progress', label: 'In progress' }, { value: 'review', label: 'In review' }, { value: 'completed', label: 'Completed' }, { value: 'on_hold', label: 'On hold' }] },
        { key: 'deadline', label: 'Deadline', type: 'date' },
        { key: 'is_completed', label: 'Completed', type: 'toggle' },
        { key: 'description', label: 'Description', type: 'textarea' },
      ]}
      columns={[
        { label: 'Project', render: (r: any) => <span className="font-medium">{r.project_name}</span> },
        { label: 'Employee', render: (r: any) => nameOf(r.employee_id) },
        { label: 'Status', render: (r: any) => <Badge tone={r.is_completed ? 'green' : 'blue'}>{r.is_completed ? 'Completed' : r.status?.replace('_', ' ')}</Badge> },
        { label: 'Deadline', render: (r: any) => fmtDate(r.deadline) },
      ]}
      mobile={(r: any) => ({ title: r.project_name, subtitle: [nameOf(r.employee_id), fmtDate(r.deadline)].filter(Boolean).join(' · '), right: <Badge tone={r.is_completed ? 'green' : 'blue'}>{r.is_completed ? 'Done' : 'Active'}</Badge> })}
    />
  );
}
