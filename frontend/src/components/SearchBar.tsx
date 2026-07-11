import {
  Button,
  MenuItem,
  Stack,
  TextField,
} from '@mui/material'

export type SearchOption<T extends string> = {
  label: string
  value: T
}

type SearchBarProps<T extends string> = {
  field: T
  keyword: string
  options: SearchOption<T>[]
  fieldLabel?: string
  keywordLabel?: string
  placeholder?: string
  onFieldChange: (field: T) => void
  onKeywordChange: (keyword: string) => void
  onReset: () => void
}

export default function SearchBar<T extends string>({
  field,
  keyword,
  options,
  fieldLabel = 'Search Field',
  keywordLabel = 'Keyword',
  placeholder = 'Enter keyword',
  onFieldChange,
  onKeywordChange,
  onReset,
}: SearchBarProps<T>) {
  return (
    <Stack direction="row" spacing={2} sx={{ mb: 2 }}>
      <TextField
        select
        label={fieldLabel}
        value={field}
        sx={{ minWidth: 200 }}
        onChange={(event) => onFieldChange(event.target.value as T)}
      >
        {options.map((option) => (
          <MenuItem key={option.value} value={option.value}>
            {option.label}
          </MenuItem>
        ))}
      </TextField>

      <TextField
        label={keywordLabel}
        value={keyword}
        placeholder={placeholder}
        sx={{ minWidth: 320 }}
        onChange={(event) => onKeywordChange(event.target.value)}
      />

      <Button variant="outlined" onClick={onReset}>
        Reset
      </Button>
    </Stack>
  )
}