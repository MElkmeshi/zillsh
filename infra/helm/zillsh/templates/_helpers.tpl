{{/* What every resource's name starts with: the release's name, short enough for a StatefulSet's. */}}
{{- define "zillsh.fullname" -}}
{{- .Release.Name | trunc 40 | trimSuffix "-" -}}
{{- end }}

{{/* A component's selector: (list $ "api"). Never changes, as Kubernetes refuses it. */}}
{{- define "zillsh.selector" -}}
app.kubernetes.io/name: zillsh
app.kubernetes.io/instance: {{ (index . 0).Release.Name }}
app.kubernetes.io/component: {{ index . 1 }}
{{- end }}

{{- define "zillsh.labels" -}}
{{ include "zillsh.selector" . }}
app.kubernetes.io/version: {{ (index . 0).Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ (index . 0).Release.Service }}
{{- end }}

{{/* The operator's Secret. Never made here: a new ZILL_SECRET_KEY loses every stored credential (decision 0016). */}}
{{- define "zillsh.secretName" -}}
{{- required "\n\nsecretName is required: the name of the Secret that holds ZILL_SECRET_KEY and the passwords, which you create before the install.\nSee https://github.com/herawais/zillsh/blob/main/docs/kubernetes.md\n" .Values.secretName -}}
{{- end }}

{{- define "zillsh.publicUrl" -}}
{{- $url := required "\n\npublicUrl is required: the address people and git providers use to reach Zillsh, such as https://zillsh.example.com\n" .Values.publicUrl -}}
{{- if not (regexMatch "^https?://[^\\s/?#@]+/?$" $url) }}{{ fail (printf "\n\npublicUrl must be http:// or https:// and a host, without a path, such as https://zillsh.example.com (got %q)\n" $url) }}{{ end -}}
{{- $url | trimSuffix "/" -}}
{{- end }}

{{/* An environment variable from the operator's Secret: (list $ "NAME" "KEY"). */}}
{{- define "zillsh.secretEnv" -}}
- name: {{ index . 1 }}
  valueFrom:
    secretKeyRef:
      name: {{ include "zillsh.secretName" (index . 0) }}
      key: {{ index . 2 }}
{{- end }}

{{/* Every pod's: not root, and no rights on the cluster but the API's, with instances. (list $ uid gid), and the service account to use, if any. */}}
{{- define "zillsh.podSecurity" -}}
{{- if gt (len .) 3 -}}
serviceAccountName: {{ index . 3 }}
automountServiceAccountToken: true
{{- else -}}
automountServiceAccountToken: false
{{- end }}
enableServiceLinks: false
securityContext:
  runAsNonRoot: true
  runAsUser: {{ index . 1 }}
  runAsGroup: {{ index . 2 }}
  fsGroup: {{ index . 2 }}
  fsGroupChangePolicy: OnRootMismatch
  seccompProfile:
    type: RuntimeDefault
{{- with (index . 0).Values.imagePullSecrets }}
imagePullSecrets:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- end }}

{{- define "zillsh.containerSecurity" -}}
securityContext:
  allowPrivilegeEscalation: false
  readOnlyRootFilesystem: true
  capabilities:
    drop: [ALL]
{{- end }}

{{/* A StatefulSet's volume, which helm uninstall leaves. (list $ .Values.postgres) */}}
{{- define "zillsh.volumeClaim" -}}
volumeClaimTemplates:
  - metadata:
      name: data
    spec:
      accessModes: [ReadWriteOnce]
      {{- with (index . 1).storageClass }}
      storageClassName: {{ . }}
      {{- end }}
      resources:
        requests:
          storage: {{ (index . 1).storage }}
{{- end }}
