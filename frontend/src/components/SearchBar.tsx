import {
  Button,
  MenuItem,
  TextField,
} from '@mui/material'
import type { ReactNode } from 'react'
import { Box } from '@mui/material'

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
  children?: ReactNode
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
  children,
  onFieldChange,
  onKeywordChange,
  onReset,
}: SearchBarProps<T>) {
  return (
    <Box
      sx={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 2,
        alignItems: 'center',
        width: '100%',
      }}
    >
      <TextField
        select
        size="small"
        label={fieldLabel}
        value={field}
        onChange={(event) =>
          onFieldChange(event.target.value as T)
        }
        sx={{
          width: {
            xs: '100%',
            sm: 220,
          },
        }}
      >
        {options.map((option) => (
          <MenuItem
            key={option.value}
            value={option.value}
          >
            {option.label}
          </MenuItem>
        ))}
      </TextField>

      <TextField
        size="small"
        label={keywordLabel}
        value={keyword}
        placeholder={placeholder}
        onChange={(event) =>
          onKeywordChange(event.target.value)
        }
        sx={{
          flex: '1 1 280px',
          minWidth: {
            xs: '100%',
            sm: 280,
          },
        }}
      />

      {children}

      <Button
        variant="outlined"
        onClick={onReset}
        sx={{
          height: 40,
          width: {
            xs: '100%',
            sm: 'auto',
          },
          ml: {
            md: 'auto',
          },
        }}
      >
        Reset
      </Button>
    </Box>
  )
}