{{- define "uniform-administration.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "uniform-administration.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- if contains $name .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}
{{- end }}

{{- define "uniform-administration.selectorLabels" -}}
app.kubernetes.io/name: {{ include "uniform-administration.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{- define "uniform-administration.labels" -}}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{ include "uniform-administration.selectorLabels" . }}
app.kubernetes.io/version: {{ .Values.image.tag | default .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{- define "uniform-administration.imageTag" -}}
{{ .Values.image.tag | default .Chart.AppVersion }}
{{- end }}

{{- define "uniform-administration.image" -}}
{{ printf "%s:%s" .Values.image.repository (include "uniform-administration.imageTag" .) }}
{{- end }}

{{/* Env vars shared by the app and the migration initContainer. */}}
{{- define "uniform-administration.envFrom" -}}
- configMapRef:
    name: {{ include "uniform-administration.fullname" . }}
- secretRef:
    name: {{ required "existingSecret is required: name of the Secret with DATABASE_URL and the other secret env vars" .Values.existingSecret }}
{{- end }}

{{- define "uniform-administration.migrationCommand" -}}
{{- if eq .Values.migration.mode "deploy" -}}
["prisma", "migrate", "deploy"]
{{- else if eq .Values.migration.mode "reset" -}}
["sh", "-c", "prisma migrate reset --force && prisma db seed"]
{{- else -}}
{{- fail (printf "migration.mode must be 'deploy' or 'reset', got '%s'" .Values.migration.mode) -}}
{{- end -}}
{{- end }}
