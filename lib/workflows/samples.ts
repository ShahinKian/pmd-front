import { apiClient } from "@/lib/http/client";
import type { WorkflowDefinition } from "@/lib/workflows/types";

interface SampleNode {
  key: string;
  name: string;
  type: number;
  description?: string | null;
  assignedRole?: string | null;
  isStart?: boolean;
  allowBacktrack?: boolean;
  sortOrder: number;
  decisionKey?: string | null;
  subWorkflowDefinitionId?: string | null;
  x: number;
  y: number;
  rules?: { field: string; operator: string; value: string; join: string }[];
}

interface SampleTransition {
  from: string;
  to: string;
  name: string;
  outcome?: string | null;
  priority: number;
}

interface WorkflowSample {
  name: string;
  description: string;
  nodes: SampleNode[];
  transitions: SampleTransition[];
}

interface CreatedNode {
  id: string;
}

function designerMetadata(x: number, y: number, rules?: SampleNode["rules"]) {
  return JSON.stringify({
    designer: {
      position: { x, y },
    },
    ...(rules ? { genericRules: { rules, trueOutcome: "yes", falseOutcome: "no" } } : {}),
  });
}

async function createWorkflowSample(sample: WorkflowSample): Promise<WorkflowDefinition> {
  const definition = await apiClient.post<WorkflowDefinition>("/workflows", {
    name: sample.name,
    description: sample.description,
  });

  const workflowId = definition.data.id;
  const created = new Map<string, string>();

  for (const node of sample.nodes) {
    const response = await apiClient.post<CreatedNode>("/workflows/" + workflowId + "/nodes", {
      key: node.key,
      name: node.name,
      type: node.type,
      description: node.description ?? null,
      assignedRole: node.assignedRole ?? null,
      isStart: node.isStart ?? false,
      allowBacktrack: node.allowBacktrack ?? false,
      sortOrder: node.sortOrder,
      decisionKey: node.decisionKey ?? null,
      subWorkflowDefinitionId: node.subWorkflowDefinitionId ?? null,
      metadataJson: designerMetadata(node.x, node.y, node.rules),
    });

    created.set(node.key, response.data.id);
  }

  for (const transition of sample.transitions) {
    const fromNodeId = created.get(transition.from);
    const toNodeId = created.get(transition.to);

    if (!fromNodeId || !toNodeId) {
      throw new Error("Workflow sample contains an invalid node reference.");
    }

    await apiClient.post("/workflows/" + workflowId + "/transitions", {
      fromNodeId,
      toNodeId,
      name: transition.name,
      outcome: transition.outcome ?? null,
      priority: transition.priority,
    });
  }

  return definition.data;
}

export const forecastWorkflowSampleName = "فرآیند پیش‌بینی - نمونه";

export function createForecastWorkflowSample() {
  return createWorkflowSample({
    name: forecastWorkflowSampleName,
    description:
      "تهیه‌کننده پیش‌بینی را ارسال می‌کند و مدیر گروه می‌تواند آن را تأیید، برای ویرایش برگرداند یا رد کند.",
    nodes: [
      {
        key: "producer-submit",
        name: "ثبت و ارسال پیش‌بینی توسط تهیه‌کننده",
        type: 1,
        description: "تهیه‌کننده پیش‌بینی را تکمیل و برای مدیر گروه ارسال می‌کند.",
        assignedRole: "Providers",
        isStart: true,
        sortOrder: 1,
        x: 900,
        y: 260,
      },
      {
        key: "group-manager-review",
        name: "بررسی مدیر گروه",
        type: 2,
        description: "مدیر گروه درباره تأیید، برگشت برای ویرایش یا رد پیش‌بینی تصمیم می‌گیرد.",
        assignedRole: "NetworkGroupManager",
        allowBacktrack: true,
        sortOrder: 2,
        x: 560,
        y: 260,
      },
      {
        key: "forecast-approved",
        name: "تأیید نهایی پیش‌بینی",
        type: 1,
        description: "پیش‌بینی توسط مدیر گروه تأیید شده است.",
        sortOrder: 3,
        x: 180,
        y: 120,
      },
      {
        key: "forecast-rejected",
        name: "رد نهایی پیش‌بینی",
        type: 1,
        description: "پیش‌بینی توسط مدیر گروه رد شده است.",
        sortOrder: 4,
        x: 180,
        y: 420,
      },
    ],
    transitions: [
      {
        from: "producer-submit",
        to: "group-manager-review",
        name: "ارسال به مدیر گروه",
        outcome: "submit",
        priority: 0,
      },
      {
        from: "group-manager-review",
        to: "forecast-approved",
        name: "تأیید",
        outcome: "approve",
        priority: 0,
      },
      {
        from: "group-manager-review",
        to: "producer-submit",
        name: "برگشت برای ویرایش",
        outcome: "return-for-edit",
        priority: 1,
      },
      {
        from: "group-manager-review",
        to: "forecast-rejected",
        name: "رد",
        outcome: "reject",
        priority: 2,
      },
    ],
  });
}

export const programProfileNoCodeSampleName = "شناسنامه برنامه - نمونه شرط‌گذاری بدون کدنویسی";

// Independent DRAFT: deliberately does not replace the active profile assignment.
export function createProgramProfileNoCodeSample() {
  return createWorkflowSample({
    name: programProfileNoCodeSampleName,
    description: "نسخه آزمایشی: تأیید مدیر گروه، تصمیم عمومی بر اساس نوع برنامه و مسیر جداگانه زنده/ضبطی. این نمونه تا زمان اعتبارسنجی و تخصیص دستی، روی شناسنامه‌های واقعی اثر نمی‌گذارد.",
    nodes: [
      {key:"profile-producer",name:"ثبت و ارسال شناسنامه",type:1,assignedRole:"Providers",isStart:true,sortOrder:1,x:1250,y:280},
      {key:"profile-manager",name:"بررسی مدیر گروه",type:2,assignedRole:"NetworkGroupManager",allowBacktrack:true,sortOrder:2,x:960,y:280},
      {key:"profile-type-condition",name:"شرط نوع برنامه: زنده است؟",type:3,decisionKey:"generic-rules",sortOrder:3,x:690,y:280,rules:[{field:"programType",operator:"eq",value:"10",join:"and"}]},
      {key:"profile-live-review",name:"بررسی ناظر زنده",type:1,assignedRole:"LiveSupervisor",sortOrder:4,x:390,y:60},
      {key:"profile-recorded-review",name:"بررسی ناظر ضبطی",type:1,assignedRole:"Supervisor",sortOrder:5,x:390,y:470},
      {key:"profile-broadcast",name:"بررسی مدیر پخش",type:2,assignedRole:"BroadcastManager",allowBacktrack:true,sortOrder:6,x:70,y:280},
      {key:"profile-planning",name:"تأیید مدیر طرح و برنامه",type:1,assignedRole:"PlanManager",sortOrder:7,x:-230,y:280},
      {key:"profile-done",name:"پایان فرآیند شناسنامه",type:1,sortOrder:8,x:-520,y:280}
    ],
    transitions: [
      {from:"profile-producer",to:"profile-manager",name:"ارسال",outcome:"submit",priority:0},
      {from:"profile-manager",to:"profile-type-condition",name:"تأیید مدیر گروه",outcome:"approve",priority:0},
      {from:"profile-manager",to:"profile-producer",name:"بازگشت برای اصلاح",outcome:"return-for-edit",priority:1},
      {from:"profile-type-condition",to:"profile-live-review",name:"بله، زنده است",outcome:"yes",priority:0},
      {from:"profile-type-condition",to:"profile-recorded-review",name:"خیر، ضبطی است",outcome:"no",priority:1},
      {from:"profile-live-review",to:"profile-broadcast",name:"تأیید ناظر زنده",outcome:"approve",priority:0},
      {from:"profile-recorded-review",to:"profile-broadcast",name:"تأیید ناظر ضبطی",outcome:"approve",priority:0},
      {from:"profile-broadcast",to:"profile-planning",name:"تأیید مدیر پخش",outcome:"approve",priority:0},
      {from:"profile-broadcast",to:"profile-manager",name:"بازگشت به مدیر گروه",outcome:"return-for-edit",priority:1},
      {from:"profile-planning",to:"profile-done",name:"تأیید نهایی",outcome:"approve",priority:0}
    ]
  });
}
