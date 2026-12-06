import type { ProviderId } from '@/lib/types/domain';

export type InterventionLevel = 1 | 2 | 3;
export type TimestampsMode = 'conservar' | 'retirar';
export type RefinementIntensity = 'suave' | 'intermedia';
export type PreserveStructureMode = 'automatico' | 'si' | 'no';
export type SubrayadoMode = 'no' | 'si';

export type TargetLanguageOption =
  | 'Español latinoamericano'
  | 'Inglés'
  | 'Portugués'
  | 'Francés'
  | 'Otro';

export interface GuionYtParameters {
  interventionLevel: InterventionLevel;
  timestampsMode: TimestampsMode;
  refineAfter: boolean;
  refinementIntensity: RefinementIntensity;
  preserveStructure: PreserveStructureMode;
  targetLanguage: TargetLanguageOption;
  customLanguage: string;
  subrayado: SubrayadoMode;
}

export type GuionYtExecutionStatus =
  | 'running_formatter'
  | 'running_refiner'
  | 'running_persuader'
  | 'completed'
  | 'error';

export interface GuionYtDocumentRecord {
  id: string;
  title: string;
  sourceFileName?: string;
  sourceFileType?: 'txt' | 'md' | 'srt' | 'pdf' | 'pasted';
  hasTimestamps: boolean;
  providerId?: ProviderId;
  modelId?: string;
  parameters: GuionYtParameters;
  rawTranscript: string;
  formatterOutput: string;
  formatterNote: string;
  formatterRawOutput?: string;
  refinerOutput: string;
  refinerNote: string;
  refinerRawOutput?: string;
  persuaderInput: string;
  persuaderOutput: string;
  persuaderObservations: string;
  persuaderRawOutput?: string;
  executionStatus?: GuionYtExecutionStatus;
  lastRunPromptName?: string;
  lastRunSummary?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PersuaderValidationReport {
  missingNumbers: string[];
  addedNumbers: string[];
  inputWords: number;
  outputWords: number;
  wordRatio: number;
  wordCountWarning: boolean;
  inputHeadingsCount: number;
  outputHeadingsCount: number;
  headingsChanged: boolean;
}
