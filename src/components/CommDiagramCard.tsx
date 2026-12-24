import React from "react";
import {
  Activity,
  ArrowRight,
  GitCompare,
  Grid,
  Lightbulb,
  Radio,
  Table2,
  Workflow,
} from "lucide-react";
import { MathText } from "./MathText";
import {
  COMM_DIAGRAM_TYPE_LABELS,
  type CommDiagramBreakdown,
  type ComparisonTable,
} from "../types/mathModels";

interface CommDiagramCardProps {
  diagram: CommDiagramBreakdown;
  index?: number;
}

function getDiagramTypeIcon(type: string) {
  switch (type.toUpperCase()) {
    case "SPECTRUM":
      return <Activity size={14} />;
    case "WAVEFORM":
      return <Radio size={14} />;
    case "CONSTELLATION":
      return <Grid size={14} />;
    case "COMPARISON":
      return <GitCompare size={14} />;
    default:
      return <Workflow size={14} />;
  }
}

export const CommDiagramCard: React.FC<CommDiagramCardProps> = ({ diagram, index }) => {
  const typeKey = (diagram.diagramType || "BLOCK_DIAGRAM").toUpperCase();
  const typeLabel = COMM_DIAGRAM_TYPE_LABELS[typeKey] ?? diagram.diagramType ?? "系統圖表";
  const sortedSteps = [...(diagram.signalFlowSteps ?? [])].sort(
    (a, b) => (a.stageOrder ?? 0) - (b.stageOrder ?? 0)
  );

  return (
    <div className="card comm-diagram-card">
      {/* 標題與圖表類型徽章 */}
      <div className="comm-diagram-header">
        <div className="badge-row">
          <span className={`badge comm-diagram-badge type-${typeKey.toLowerCase()}`}>
            {getDiagramTypeIcon(typeKey)}
            <span style={{ marginLeft: 4 }}>{typeLabel}</span>
          </span>
          {typeof index === "number" && (
            <span className="badge" style={{ background: "var(--surface-variant)", color: "var(--text-muted)" }}>
              圖表 {index + 1}
            </span>
          )}
          <strong style={{ fontSize: "1.04rem", color: "var(--text)" }}>
            {diagram.titleZh || diagram.titleEn || "通訊系統圖表拆解"}
          </strong>
        </div>
        {diagram.titleEn && diagram.titleZh && (
          <div style={{ fontSize: "0.84rem", color: "var(--text-muted)", marginTop: 2 }}>
            {diagram.titleEn}
          </div>
        )}
      </div>

      {/* 中段：訊號流向鏈 */}
      {sortedSteps.length > 0 && (
        <div style={{ display: "grid", gap: 8 }}>
          <div className="math-sub-label">訊號處理與流向鏈（Signal Flow）</div>
          <div className="comm-signal-chain">
            {sortedSteps.map((step, idx) => (
              <React.Fragment key={`${step.stageOrder}_${idx}`}>
                <div className="comm-signal-stage">
                  <div className="comm-stage-top">
                    <span className="badge badge-mastered">
                      階段 {step.stageOrder || idx + 1}
                    </span>
                    <div style={{ minWidth: 0 }}>
                      {step.blockNameZh && (
                        <strong style={{ fontSize: "0.94rem", display: "block" }}>
                          {step.blockNameZh}
                        </strong>
                      )}
                      {step.blockNameEn && (
                        <span
                          style={{
                            fontSize: "0.78rem",
                            color: "var(--text-muted)",
                            display: "block",
                          }}
                        >
                          {step.blockNameEn}
                        </span>
                      )}
                    </div>
                  </div>

                  {step.inputSignalLatex && (
                    <div className="comm-stage-io">
                      <span className="comm-io-tag">輸入</span>
                      <div className="comm-io-math">
                        <MathText text={step.inputSignalLatex} displayMode="formula-inline" />
                      </div>
                    </div>
                  )}

                  {step.operationZh && (
                    <div className="comm-stage-op">
                      <MathText text={step.operationZh} />
                    </div>
                  )}

                  {step.outputSignalLatex && (
                    <div className="comm-stage-io is-output">
                      <span className="comm-io-tag">輸出</span>
                      <div className="comm-io-math">
                        <MathText text={step.outputSignalLatex} displayMode="formula-inline" />
                      </div>
                    </div>
                  )}
                </div>

                {idx < sortedSteps.length - 1 && (
                  <div className="comm-stage-arrow" aria-hidden="true">
                    <ArrowRight size={18} />
                  </div>
                )}
              </React.Fragment>
            ))}
          </div>
        </div>
      )}

      {/* 下方雙欄：時域意義 vs 頻域／頻譜變化 */}
      {(diagram.timeDomainNoteZh || diagram.freqDomainNoteZh) && (
        <div className="comm-domain-grid">
          {diagram.timeDomainNoteZh && (
            <div className="comm-domain-box">
              <div className="comm-domain-title">時域意義（Time Domain）</div>
              <MathText text={diagram.timeDomainNoteZh} />
            </div>
          )}
          {diagram.freqDomainNoteZh && (
            <div className="comm-domain-box is-freq">
              <div className="comm-domain-title">頻域／頻譜變化（Frequency Domain）</div>
              <MathText text={diagram.freqDomainNoteZh} />
            </div>
          )}
        </div>
      )}

      {/* 高亮：考試與設計重點 */}
      {diagram.keyInsightZh && (
        <div className="comm-insight-box">
          <div className="comm-insight-head">
            <Lightbulb size={16} />
            <span>考試與設計重點</span>
          </div>
          <MathText text={diagram.keyInsightZh} />
        </div>
      )}
    </div>
  );
};

interface ComparisonTableCardProps {
  table: ComparisonTable | null | undefined;
}

export const ComparisonTableCard: React.FC<ComparisonTableCardProps> = ({ table }) => {
  if (!table || !Array.isArray(table.headers) || table.headers.length === 0) {
    return null;
  }

  return (
    <div className="comm-table-card">
      <div className="comm-table-header">
        <Table2 size={16} color="var(--primary)" />
        <strong>{table.titleZh || "系統觀念比較矩陣表"}</strong>
      </div>
      <div className="comm-table-wrap">
        <table className="comm-comparison-table">
          <thead>
            <tr>
              {table.headers.map((header, idx) => (
                <th key={idx}>
                  <MathText text={header} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, rIdx) => (
              <tr key={rIdx}>
                {table.headers.map((_, cIdx) => (
                  <td key={cIdx}>
                    <MathText text={row[cIdx] ?? ""} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
